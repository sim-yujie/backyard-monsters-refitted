"""Ichi. Model coordinates in half pixels at battle scale."""
from math import cos, sin, tau, radians
from random import Random
import bpy
from mathutils import Matrix, Vector as V
import paint

X,Y,Z = V((1,0,0)), V((0,1,0)), V((0,0,1))
sides = (-1,1)


def group(name, parent=None, at=(0,0,0)):
    o = bpy.data.objects.new(name,None)
    bpy.context.collection.objects.link(o)
    o.parent = parent
    o.location = at
    return o


def pigment(name, shades):
    def rgb(s):
        return tuple((b/255)**2.2 for b in bytes.fromhex(s))
    return paint.skin(name, *map(rgb,shades.split()), mottling=.092, crease=.72)


def palette():
    global hide, gold, foot, bone, nail, wing, red, tongue, socket, eye
    global caramel, dark, rim, gum, web, flare, rootfur
    hide = pigment("Ochre", "a26740 613113 290f05")
    gold = pigment("Mane", "bf8436 733c0b 361704")
    foot = pigment("Tarsus", "ffb043 bf5405 602001")
    bone = pigment("Ivory", "fff4cc dda960 703d14")
    nail = pigment("Flint", "dad9d3 79787a 393337")
    wing = pigment("Fan", "bb463b 771e1c 3d100c")
    red = pigment("Throat", "a6261a 711113 2e0809")
    tongue = pigment("Tongue", "f55545 ba1418 51070c")
    socket = pigment("Umber", "5e290d 321309 1c0906")
    eye = pigment("Amber", "ff9922 f95400 de1d00")
    eye.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 2.55
    caramel = pigment("Honey", "dc9d49 844612 491e05")
    dark = pigment("Leather", "a55e34 6e3519 391405")
    rim = pigment("Crest", "dba35f 834a19 361300")
    gum = pigment("Lip", "ee7858 a13321 550e09")
    web = pigment("Pleat", "8f3728 57191a 2f0f0e")
    rootfur = pigment("Ruff", "a26429 61330c 301607")
    flare = pigment("Fire", "fffab5 ffbd40 ffa021")
    flare.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 4


def smooth(path, steps):
    """Catmull-Rom sections interpolate radii alongside the centreline."""
    for i,(b,c) in enumerate(zip(path,path[1:])):
        a,d = path[max(0,i-1)],path[min(len(path)-1,i+2)]
        for j in range(steps):
            t = j/steps
            yield (b + .5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a))))
    yield path[-1]


def mesh(parent, mat, rings):
    n = len(rings[0])
    vs = [p for ring in rings for p in ring]
    fs = [(j,(j//n)*n+(j+1)%n,(j//n+1)*n+(j+1)%n,j+n)
          for j in range(len(vs)-n)]
    fs += [tuple(reversed(range(n))),tuple(range(len(vs)-n,len(vs)))]
    data = bpy.data.meshes.new(mat.name)
    data.from_pydata(vs,[],fs)
    data.materials.append(mat)
    for f in data.polygons:
        f.use_smooth = True
    o = bpy.data.objects.new(mat.name,data)
    bpy.context.collection.objects.link(o)
    o.parent = parent
    return o


def sweep(parent, mat, path, axis=None, n=16, steps=3):
    # x,y,z, radius along first axis, radius across. Transport the first
    # axis along a curved centreline unless an explicit section is given.
    points = list(smooth([V((*p,p[3])) if len(p)==4 else V(p) for p in path],steps))
    rings = []
    for i,p in enumerate(points):
        if axis:
            u,v = axis
        else:
            tangent = (points[min(i+1,len(points)-1)].xyz-points[max(i-1,0)].xyz).normalized()
            if i==0:
                u = Y if abs(tangent.y)<.9 else X
            v = tangent.cross(u).normalized()
            u = v.cross(tangent)
        rings.append([p.xyz+max(.018,p[3])*cos(tau*k/n)*u+max(.018,p[4])*sin(tau*k/n)*v
                      for k in range(n)])
    return mesh(parent,mat,rings)


def pod(parent,mat,c,a,b,d):
    return mesh(parent,mat,[[V(c)+sin(t)*d+cos(t)*(cos(k*tau/24)*a+sin(k*tau/24)*b)
                            for k in range(24)] for t in [(i/12-.5)*3.13 for i in range(13)]])



def lock(parent,mat,base,tip,out,width):
    a,b = V(base),V(tip)
    d = b-a
    sweep(parent,mat,[(*a,.53*width),(*(a+.27*d+.32*out),width),
                      (*(a+.72*d+.52*out),width*.49),(*b,.02)],n=9,steps=2)


def pelt():
    # The double slope of the shoulders determines how the locks fall.
    rng = Random(6)
    for j,(z,x,rx,ry,count) in enumerate([
        (21,-6,4,5,17),(18,-5,6.9,7.5,23),(15,-4,8.3,9,25),
        (12,-3,10,10,31),(9,-2,11,10.6,32),(6,-1,12,9.7,29)]):
        for i in range(count):
            t = (i+.5*(j%2)+rng.uniform(-.22,.22))*tau/count
            if cos(t)>.62 or (j==0 and cos(t)<-.15):
                continue
            out = V((cos(t),sin(t),0))
            p = V((x+rx*out.x,ry*out.y,z+rng.uniform(-.45,.45)))
            tip = p+out*rng.uniform(.8,2.6)+V((2.1 if cos(t)>.05 else -.55,p.y*.03,-rng.uniform(4.2,6.7)))
            tip.z=max(tip.z,1.25+4.55*abs(out.y))
            lock(body,rng.choice([caramel,gold,gold,rootfur]),p-out,tip,out*1.85,rng.uniform(1.28,1.86))
            lock(body,gold,p+out*.19,tip+out*1.4+V((-.48,rng.uniform(-1.4,1.4),.96)),out*1.4,.87)

    for s in sides:
        for j in range(3):
            for i in range(10-j*2):
                x = i*1.32-1
                z = 11.5 + j*2.25 - x*.53
                p = V((x,s*(10.1-.24*j-.018*x*x),z))
                out = V((.4,s,0))
                lock(body,rng.choice([caramel,gold]),p-out*1.7,p+out+V((2.1,0,-3.2)),out*2,1.54)
        for i in range(12):
            t = i/12
            p = V((4+t*15,s*(10.1-8*t**3),7.8-3.5*t))
            out = V((.4,s*.85,0))
            lock(body,caramel if i%3 else gold,p-out,p+out+V((1.3,0,-rng.uniform(2,3.6))),out,1.3)


def fans(s):
    # One pleated hide per side, sharing a ridge. Ribs radiate from
    # the horn roots towards the scalloped edge over the haunch.
    def panel(u,t):
        arch = sin(u*tau/2)
        return V((-7.5-11.6*u+5.4*t*u-.8*arch,
                  s*t*(7.8+4.2*u+2.6*arch),
                  30-8.1*u-8.7*t+1.6*arch+.42*cos(t*tau*4)))
    rings = []
    for i in range(17):
        u = i/16
        top = [panel(u,j/32) for j in range(33)]
        rings.append(top+[p-.75*Z for p in reversed(top)])
    mesh(mantle,wing,rings if s==1 else [r[::-1] for r in rings])
    for j in range(5):
        if j==0 and s<0:
            continue
        sweep(mantle,web,[(*panel(i/8,j/4),.48-.18*i/8) for i in range(9)])
    sweep(mantle,web,[(*panel(0,j/32),.46) for j in range(33)],steps=1)
    sweep(mantle,web,[(*panel(1,j/32),.38) for j in range(33)],steps=1)


def hackles():
    # Cover the moving shoulder right up to the wing hem. The lowest
    # locks fall longest at the centre of the rump.
    rng = Random(16)
    for i in range(-4,5):
        t = i*.22
        p = V((-9-6.3*cos(t),7*sin(t),22-abs(i)*.72))
        out = V((-cos(t),sin(t),0))
        lock(mantle,gold if i%3 else caramel,p-out,p+2*out-Z*(6+.6*cos(i*5)),out*2,1.46)
    for j,(z,rx,ry) in enumerate(((19.5,5.7,7.8),(17.5,7,9),(15,8.3,10),
                                   (12,8.7,10.7),(9,8.4,11),(6,7.6,10))):
        for i in range(-8,9):
            t = (i+.45*(j%2)+rng.uniform(-.19,.19))*.208
            out = V((-cos(t),sin(t),0))
            p = V((-8-rx*cos(t),ry*sin(t),z+rng.uniform(-.6,.6)))
            drop = rng.uniform(4.8,6.7)
            tip = p+out*rng.uniform(.8,1.72)-drop*Z
            tip.z = max(tip.z,1.4+abs(out.y)*5.6)
            if tip.z>p.z-2:
                continue
            lock(mantle,rng.choice((gold,gold,caramel,rootfur)),
                 p-out,tip,out*2,rng.uniform(1.28,1.68))
            lock(mantle,caramel if i%3 else gold,p+out*.16,
                 tip+out*.88+Z*.95+Y*rng.uniform(-1.3,1.3),out*1.66,.76)


def nape():
    # Concentric folds and a tufted ridge exposed when the upper jaw lifts.
    for s in sides:
        for i in range(3):
            z = 22.65-i*1.55
            x = -4.1-1.9*i
            sweep(face,rim if i==0 else hide,[(x+1,.1*s,z+.42,.62),
                  (x,3*s,z+.44,.86),(x+.9,6*s,z-.01,.76),(x+2,8*s,z-1.5,.27)])
        for i in range(7):
            f = i/6
            p = V((-8.4+3.2*f*f,s*(.34+7.55*f),21.3-1.25*f))
            lock(face,caramel if i%2 else gold,p+X,
                 p+V((-3.95,1.45*s,-4.3+cos(4*i))),-X*1.9,1.45)
    sweep(face,rim,[(-2.1,0,21,2.69),(-2.5,0,23,2.71),(-2.55,0,23.9,1.9)])
    sweep(face,bone,[(-2.5,0,23,2.24),(-2.55,0,25.1,1.94),(-2.4,0,30.8,.02)])


def trunk():
    sweep(body,rootfur,[(0,0,1.8,2,2),(0,0,3,8,7),(-1,0,6,12.6,10),
                     (-3,0,11,10.8,11),(-5,0,17,6.8,8),(-6,0,22,4,5),(-6,0,24,1,1)],(X,Y),32)
    pelt()
    sweep(body,hide,[(-6,0,13,9,4),(0,0,10,10.7,5),(7,0,7,10,4),
                     (14,0,5.5,7,2.6),(18,0,4.7,4,1.6),(20,0,4.5,.1,.1)],(Y,Z),32)
    sweep(body,red,[(-3,0,14,5,2),(3,0,12.3,8,2.5),(8,0,9.6,8,1.6),
                    (13,0,7.8,6,1.6),(18.6,0,5.8,2,.7)],(Y,Z))
    sweep(body,tongue,[(4,0,11.4,4,1.6),(10,0,10.1,3.4,1.37),(16,0,7.7,3,1.6),
                       (19,0,5,2.4,1.5),(19.8,0,3.6,.2,.2)],(Y,Z))
    for s in sides:
        sweep(body,tongue,[(6,1*s,11.27,1.4),(11,1.45*s,10.29,1.32),(16,1.3*s,8.6,1.36),
                           (19.5,1.2*s,5,1.2),(20,1.4*s,2.3,.05)])
        for i in range(4):
            x = 10+i*1.75
            z = 10.83-i*.66
            sweep(body,gum,[(x,1.4*s,z,.34),(x+.42,2.5*s,z-.26,.52),(x+.18,3.16*s,z-1,.2)])
        sweep(body,gum,[(4,s*8,12,1.2),(10,8*s,9,1.45),(15,s*6,7.7,1),(18.6,s*2,5.8,.6)])
        sweep(body,rim,[(2,s*9,12,1.5),(8,9.25*s,9,1.4),(13,8*s,6.5,1.05),(18,3*s,5,.7)])
        sweep(body,dark,[(9,7*s,8,2.2),(10.6,7*s,9.6,2.82),(11.25,7.2*s,10.45,2.25)])
        sweep(body,bone,[(10.4,7*s,9.5,2),(11.7,7.25*s,11,2.35),
                         (13.05,7.65*s,13.9,1.46),(13.6,7.7*s,17.75,.02)])
        for i in range(3):
            y = s*(2.7+1.63*i)
            sweep(body,bone,[(17.4-i,y,6+i*.5,1.04),(18-i,y,7.3+i*.6,.83),
                             (18.2-i,y-s*.26,9.1+i*.5,.02)])


def glower(s):
    u = V((-.48*s,.9,.36*s)).normalized()
    normal = u.cross(V((-.52,-.49*s,.83))).normalized()
    v = normal.cross(u)
    c = V((5.35,5.2*s,18.55))
    def at(x,y,z):
        return c+x*s*u+y*v+normal*z

    pod(face,socket,c,u*4.65,v*2.53,normal*1.94)
    lid = group("Blink",face,c)
    lid.rotation_euler = Matrix((u,v,normal)).transposed().to_euler()
    lids.append(lid)
    sweep(lid,eye,[(s*x,y,z,w,d) for x,y,z,w,d in [
        (-3.73,-.04,1,.08,.1),(-1.42,-.04,1.65,.98,.66),(.8,0,1.72,1.18,.69),
        (2.15,.14,1.44,.82,.58),(3.84,.34,1,.04,.06)]],(Y,Z*s))
    pod(lid,flare,(-s*.52,0,2.26),X*.83,Y*.9,Z*.29)
    for material,path in [
        (dark,[(-4.8,.02,-.55,.2),(-2,1.3,1,1),(1.6,1.8,1.2,1.18),(4.48,.7,0,.7),(4.9,.4,-1.12,.1)]),
        (rim,[(-4.75,-.05,.43,.09),(-2.3,1.16,1.84,.58),(1,1.62,1.84,.74),(4.3,.86,.88,.5),(5,.24,-.4,.1)]),
        (hide,[(-4.8,-.5,.3,.18),(-2,-2.06,.66,.72),(1.3,-2.3,.81,.75),(4.1,-1,.28,.58),(4.95,.46,-.5,.2)]),
        (dark,[(-3,-2.3,-.14,.42),(.5,-3.2,-.04,.63),(3.8,-2.12,-.35,.65),(5,-.4,-1,.2)]),
        (rim,[(-3,-2.75,-.2,.19),(.4,-3.57,.12,.45),(3.7,-2.75,-.45,.42),(5.4,-1,-1,.08)])]:
        sweep(face,material,[(*at(x,y,z),w) for x,y,z,w in path])


def mask():
    global fangs
    fangs = []
    sweep(face,hide,[(-9,0,19,3,2),(-6,0,19,9,4),(-1,0,18,11,5.1),
                     (4,0,16.8,10,4.5),(7,0,15.6,7,3),(9.2,0,15.6,2,.5)],(Y,Z),32)
    sweep(face,red,[(-6,0,15,4,1),(-1,0,13.7,8,2.3),(5,0,13.5,7.4,2),(8,0,14,4,1)],(Y,Z))
    sweep(face,rim,[(2,0,20.8,2.6),(3.3,0,21.76,2.5),(3.86,0,22.4,1.85)])
    sweep(face,bone,[(3.3,0,21.65,1.9),(4.16,0,23.4,1.69),(4,0,27.6,.01)])
    for s in sides:
        glower(s)
        sweep(face,dark,[(7.8,0,16,.5),(8.55,2*s,15.8,.61),(7.5,4.7*s,15.36,.49),(7,6.3*s,14.5,.15)])
        sweep(face,rim,[(8.4,0,16.1,.18),(8.6,1.85*s,16.3,.36),(7.98,4.4*s,15.8,.4),(6,6.4*s,15.22,.1)])
        sweep(face,rim,[(-2,7*s,20,3),(-2,7.92*s,21.7,3.33),(-2,8.4*s,22.3,2.78)])
        sweep(face,bone,[(-2,7.9*s,21.75,2.5),(-2,8.4*s,23.3,2.65),(-2.6,9*s,25.5,1.76),(-3.8,10*s,29.65,.01)])
        for x,y,z in [(-5,3,22),(1,10.1,18)]:
            sweep(face,bone,[(x,y*s,z,1.24),(x-.2,(y+.56)*s,z+1.34,1.13),(x-.9,(y+1)*s,z+3,.02)])
        sweep(face,rim,[(7.9,.2*s,17,.35),(6.25,1*s,19.5,.7),(3,3*s,21.7,.73),(-2,5*s,22.5,.44)])
        sweep(face,hide,[(7,6.8*s,15,1.47),(5,8*s,14,1.54),(3,9.1*s,12.1,.33)])
        sweep(face,gum,[(9,0,15.1,.69),(8.7,3*s,15.06,.87),(7.56,6*s,14.91,1)])
        for i in range(3):
            y = s*(1.13+2.1*i)
            fang = sweep(face,bone,[(7.56-i*.51,y,15.46,1),(9.14-i*.38,y,13.85,1.18),
                             (10.5-i*.32,y-s*.43,10.95+(i%2)*1.6,.02)])
            fangs.append(fang)


def legs():
    for a in sides:
        for s in sides:
            thigh = group("Haunch",root)
            shin = group("Shank",root)
            knee = group("Knee",root)
            paw = group("Foot",root)
            limbs[a,s] = thigh,shin,knee,paw
            sweep(thigh,foot,[(0,0,0,2.42),(0,0,3,2.26),(0,0,6,2.39)])
            sweep(shin,foot,[(0,0,0,2.2),(0,0,3,1.6),(0,0,5.5,1.84)])
            for z in [3.5,4.62]:
                sweep(shin,foot,[(0,0,z-.51,1.6),(0,0,z,1.96),(0,0,z+.47,1.66)])
            sweep(knee,foot,[(0,0,-2,1.8),(0,0,-.68,2.69),(0,0,.32,2.73),
                             (0,0,.54,2.43),(0,0,.91,2.54),(0,0,2.16,1.84),(0,0,2.6,.21)])
            for i in range(11):
                t = i*tau/11
                out = V((cos(t),sin(t),0))
                lock(knee,caramel if i%3 else gold,out*1.86-Z*1.25,
                     out*(3.32+.5*sin(i*4))-Z*(4.21+.68*cos(i*5)),out*1.74,1.05)
                lock(knee,gold,out*1.7-Z*1.4,out*3.8-Z*3.2+X*.54,out*2.84,.64)
            pod(paw,foot,(0,0,1.57),X*2.42,Y*2.22,Z*1.44)
            for angle in (-1.43,-.37,.73,2.17):
                d = V((a*cos(angle+.63),s*sin(angle+.63),0))
                p = V((0,0,1.34))
                length = .65 if angle>2 else (.91 if angle>.5 else 1)
                d *= length
                sweep(paw,foot,[(*p,1.5),(*(p+2.8*d),1.03),(*(p+4*d),1.48),(*(p+4.82*d-Z*.23),.95)])
                for r in (2.06,3.1):
                    sweep(paw,foot,[(*(p+(r-.56)*d),1.09),(*(p+r*d),1.39),(*(p+(r+.52)*d),1.11)])
                sweep(paw,nail,[(*(p+4.18*d),1.25),(*(p+5.89*d-Z*.15),1.08),(*(p+8.35*d-Z*1.33),.02)])


def build():
    global root, body, face, limbs, lids, swivel, mantle
    palette()
    limbs,lids = {},[]
    root = group("Prowl")
    root.scale = (.05,)*3
    swivel = group("Look",root)
    body = group("Mantle",swivel)
    face = group("Crown",body)
    trunk()
    for o in body.children:
        if o.type == "MESH":
            for vertex in o.data.vertices:
                p = vertex.co
                if p.x < 0:
                    p.x *= 1-min(.12,max(0,(p.z-6)*.01))
                    p.y *= 1.13-min(.36,max(0,(p.z-6)*.021))
                else:
                    p.x *= .85
    mantle = group("Ridge",body)
    # The raised hackles stay between the wing roots and the moving skull.
    sweep(mantle,rootfur,[(-7,0,9,8,11),(-8,0,16,8,10),(-9,0,21,6.5,7),
                          (-9,0,24,4,4.2),(-9,0,28.8,.9,.6)],(X,Y))
    hackles()
    for s in sides:
        fans(s)
    mask()
    nape()
    # Rake the mask back to the peak. Apply the same shear in the
    # oblique local frames of the eyelids so the blink stays seated.
    def rake(p):
        x,y,z = p
        return V((x-.27*(min(z,23)-14)+1,y,z-.17*x-.065*(z-15)-.54))
    for o in face.children:
        if o.type == "MESH":
            for vertex in o.data.vertices:
                vertex.co = rake(vertex.co)
    for lid in lids:
        basis = lid.rotation_euler.to_matrix()
        center = lid.location.copy()
        for o in lid.children:
            for vertex in o.data.vertices:
                vertex.co = basis.transposed() @ (rake(center+basis @ vertex.co)-rake(center))
        lid.location = rake(center)
    # Drive the tongue from its root. The throat fans out only on the
    # two wide-open frames, bridging the jaw hinge to the palate.
    global tongue_parts, throat, palate
    tongue_parts = [o for o in body.children if o.type=="MESH" and o.data.materials[0]==tongue]
    throat = group("Gape",body)
    sweep(throat,red,[(2,0,10,3,5),(5,0,13,5.4,8),(6,0,16,5,8),
                      (8,0,19,3.5,6),(8,0,21,2,4)],(X,Y))
    palate = group("Palate",face)
    for i in range(4):
        x = 1.1+i*1.86
        z = 11.15-i*.25
        sweep(palate,gum,[(x,-6,z+1.5,.2),(x,-3,z+.14,.52),(x+.6,0,z-.22,.61),
                          (x,3,z+.14,.52),(x,6,z+1.5,.2)])
    for s in sides:
        sweep(throat,gum,[(8,s*6,11,1.4),(9,6.7*s,14,1.1),
                          (9,6.7*s,16,1.14),(9,5*s,19,1.2)])
        sweep(palate,gum,[(9.1,0,13.28,.83),(8.78,3*s,13.2,.93),
                          (7.8,5.6*s,13.25,.89),(6.1,7*s,13.83,.51)])
        for i in range(3):
            y = (1.24+2.29*i)*s
            x = 8.87-i*.57
            tip = (8.7,10.15,7.05)[i]
            sweep(palate,bone,[(x,y,13.3,1.1),(x-.52,y,12.02,1.31),
                               (x-1.82,y,10.66 if i==1 else 10.08,.85),
                               (x-3.9+i%2*1.55,y*.89,tip,.02)])
    legs()
    return root


def span(o,p,q,length):
    o.location = p
    o.rotation_euler = (q-p).to_track_quat('Z','Y').to_euler()
    o.scale.z = (q-p).length/length


def pivot(part,centre,offset,scale,pitch,roll=0,yaw=0):
    part.rotation_euler = tuple(map(radians,(roll,-pitch,yaw)))
    part.scale = scale
    part.location = V(centre)+V(offset)-part.rotation_euler.to_matrix() @ (V(scale)*V(centre))


def view_driver(channel,axis,expression,*properties):
    d = swivel.driver_add(channel,axis).driver
    sources = [("heading",root.parent,"rotation_euler[2]")]
    sources.extend((key,root,f'["{key}"]') for key in properties)
    for name,obj,path in sources:
        v = d.variables.new()
        v.name = name
        v.type = "SINGLE_PROP"
        v.targets[0].id = obj
        v.targets[0].data_path = path
    d.expression = expression


def pose(row_name,phase):
    # The painting stretches the front view, especially on impact.
    # Shape the torso around planted feet, keeping the ridge visible
    # as the creature turns away. The turn pivot exists after build.
    attack = round(phase*5) if row_name=="attack" else -1
    wide = attack in (1,2)
    root["lift"] = {1:.19,2:.45,3:.48}.get(attack,.16)
    root["rear"] = {1:-.01,2:-.075}.get(attack,.17)
    root["width"] = .16 if wide else .07
    root.update_tag()
    if not swivel.animation_data:
        view_driver("rotation_euler",2,".42*cos(heading)*max(0,sin(heading))")
        view_driver("scale",1,"1 + .10*max(0,-sin(heading))**3 - width*max(0,sin(heading))",
                    "width")
        view_driver("scale",2,".925 + lift*max(0,-sin(heading))**10 + rear*max(0,sin(heading))**2",
                    "lift","rear")
    t = tau*phase
    dx = dy = dz = roll = pitch = yaw = spread = reach = 0
    jaw,stretch,height,blink = 8.7,1,1,1
    walking = row_name=='walk'
    if walking:
        # Diagonal pairs swing forward off the ground and push back in stance.
        roll = sin(t)*5
        yaw = cos(t)*8
        dy = -sin(t)*1.1
        height = .885-.059*cos(2*t)
        dz = .19-1.29*cos(2*t)
        pitch = 2.15*sin(2*t)-4.3
        jaw += 1.4*sin(2*t)
    elif row_name=='attack':
        # Wind up, rear, drive through, compress, recover.
        dx,dz,height,pitch,jaw,stretch,spread,reach = [
            (-1.8,-1.68,.708,-7,5,1,1,0),
            (-.6,2.7,1.01,6,32,1.04,-.45,.35),
            (2,.3,.85,-2,35,1.06,.25,1.1),
            (2.5,-.85,.85,-6,25,1.08,1.1,2),
            (.35,-.5,.91,-4.6,8,1,.4,.2)
        ][attack]
    else:
        sniff = [0,0,0,.22,1,.29,0,0][round(phase*8)%8]
        blink = [1,1,1,.83,.04,1,1,1][round(phase*8)%8]
        dy = sin(t)*.74
        dz = .77*sin(t)+sniff*.54
        roll = 2.8*sin(t)+sniff*3
        pitch = 1.9*sin(t)+sniff*2.8-4
        height = .955+.048*sin(t)
        jaw += 1.4*sin(t)+sniff*7
        yaw = -sniff*6
    length = {1:.96, 2:1.06, 3:1.04}.get(attack,.985)
    pivot(body,(0,0,9),(dx+1.8,dy,dz+.72),(length,1,height),pitch,roll,yaw)
    # Pitch the whole wedge first. The wide gape rotates about a high
    # hinge, giving the horns clearance to swing over the shoulders.
    pivot(mantle,(-7,0,10),(0,0,0),(1,1,{1:1.25,2:1.13}.get(attack,1)),
          {1:-11,2:-6}.get(attack,0))
    if wide:
        pivot(face,(0,0,28),(-.55,0,4.35 if attack==1 else 1.35),(stretch,1,1),jaw)
    else:
        pivot(face,(-3,0,17),((stretch-1)*23,0,1.15),(stretch,1,1),jaw)
    # Unfold the fangs beneath the gum when the palate faces the camera.
    for o in fangs:
        o.hide_render = wide
    for o in (*throat.children,*palate.children):
        o.hide_render = not wide
    for o in tongue_parts:
        whip = {2:(1.13,9),3:(1.09,4)}.get(attack,(1,0))
        pivot(o,(6,0,11),(0,0,0),(whip[0],1,1),whip[1])
    for lid in lids:
        lid.scale.y = blink
    for (a,s),(thigh,shin,knee,paw) in limbs.items():
        hip = body.location + body.rotation_euler.to_matrix() @ V((6.45*a*length,7*s,9*height))
        step = a*s*cos(t) if walking else 0
        up = max(0,a*s*sin(t)) if walking else 0
        paw.location = V(((9 if a>0 else -11.65)-4*step+reach*a,
                          ((14.15 if a>0 else 12)+spread+up)*s,3.9*up))
        paw.rotation_euler.y = radians(14*up*a)
        joint = paw.location.lerp(hip,.25)+V((a*1.9,1.8*s,6.25+dz*.27-up))
        if attack==1 and a>0:
            joint += V((2.45,0,2.2))
        knee.location = joint
        span(thigh,hip,joint,6)
        span(shin,joint,paw.location+1.5*Z,5.5)
        shin.scale.x = shin.scale.y = 1.27 if attack==1 and a>0 else 1
