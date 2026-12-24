"""Slimeattikus. Dimensions in battle pixels, +X through the bridge of the nose."""
from math import sin, cos, pi, tau, sqrt, exp
import bpy
import paint

# Puddle radius, crown, eye radius and spacing, mouth angle and half-width.
POOL, HEIGHT = 19, 17
EYE, SPACING = 3.25, 4.45
YAW, HALF = .56, .482


def rgb(code):
    return tuple(((v/255+.055)/1.055)**2.4 for v in bytes.fromhex(code))


def palette():
    def wash(tag, shadow, mid, sun, shine=0):
        mat = paint.skin(tag, rgb(sun), rgb(mid), rgb(shadow), mottling=.12, crease=.96)
        shader = mat.node_tree.nodes["Principled BSDF"]
        if shine:
            shader.inputs["Roughness"].default_value = .235
            shader.inputs["Specular IOR Level"].default_value = shine
        # Freckles collect in the lower washes. Leave the main planes clear.
        if tag in ("Olive", "Lip"):
            shader.inputs["Specular Tint"].default_value = (.86,1,.05,1)
            node, mix = paint._brushes(mat.node_tree)
            uv = node("TexCoord", {}, "Generated")
            spots = node("TexNoise", {"Vector": uv, "Scale": 28, "Detail": 1.6})
            weight = node("MapRange", {"Value": spots, "From Min": .61, "From Max": .72,
                                       "To Max": .78}, interpolation_type="SMOOTHSTEP")
            for channel in ("Emission Color","Base Color"):
                plug = shader.inputs[channel]
                old = plug.links[0].from_socket
                mat.node_tree.links.new(mix(old, (.009,.02,.001,1), weight),plug)
            # Short, bright wet planes over deep contact shadows.
            for part in mat.node_tree.nodes:
                if part.type == "AMBIENT_OCCLUSION":
                    part.inputs["Distance"].default_value = .27
                if part.type == "MAP_RANGE" and .47 < part.inputs["From Min"].default_value < .49:
                    part.inputs["From Min"].default_value = .598
                    part.inputs["From Max"].default_value = .98
            # Let the wet sheen break up on the crown, fading into matte olive
            # at ground level where horizontal lobes would mirror the sky.
            z = node("SeparateXYZ", {"Vector": uv}, "Z")
            gloss = node("MapRange", {"Value": z, "From Min": .08, "From Max": .17})
            # Keep the painted highlights but suppress grazing reflections.
            glaze = shader.inputs["Emission Color"].links[0].from_socket
            puddle = node("Emission", {"Color": glaze, "Strength": 1.14})
            surface = node("MixShader", {0: gloss, 1: puddle, 2: shader.outputs[0]})
            mat.node_tree.links.new(surface, mat.node_tree.nodes["Material Output"].inputs["Surface"])
        return mat
    return dict(
        flank=wash("Olive", "12270b", "56781e", "cafd3d", .27),
        pool=wash("Thin slime", "334604", "668c13", "c8ef43", .22),
        lip=wash("Lip", "0c2006", "415b12", "acce57", .18),
        gum=wash("Gum", "5d2929", "702e32", "c9776e"),
        ivory=wash("Fang", "724330", "caa677", "fff1d0"),
        pit=wash("Gullet", "120706", "1d0b08", "31120c"),
        iris=wash("Amber", "522401", "f97504", "ffbd20", .35),
        pupil=wash("Slit", "080403", "100704", "1b0b03"),
    )


def interpolate(points, steps=3):
    for k in range(len(points)-1):
        for j in range(steps):
            t = j/steps
            yield tuple(b + .5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)))
                        for a,b,c,d in zip(points[max(k-1,0)], points[k],
                                           points[k+1], points[min(k+2,len(points)-1)]))
    yield points[-1]


def loft(mat, rings, reverse=False, recess=None):
    prev = None
    for ring in rings:
        start = len(verts)
        for p in ring:
            verts.append(p[:3])
            creases.append(recess(*p) if recess else (p[3] if len(p)>3 else 0))
        n = len(verts)-start
        if prev is not None:
            for i in range(n):
                j = (i+1)%n
                face = (prev+i, prev+j, start+j, start+i)
                faces.append(face[::-1] if reverse else face)
                indices.append(keys.index(mat))
        prev = start


def angles(n):
    return [tau*i/n for i in range(n)]


def oval(mat, center, radii, transform=None, n=32):
    x,y,z = center
    a,b,c = radii
    def point(t,p):
        xyz = (x+a*cos(t)*cos(p), y+b*sin(t)*cos(p), z+c*sin(p))
        return transform(*xyz) if transform else xyz
    loft(mat, ([point(t,(i/n*2-.5)*pi*.9999) for t in angles(n)] for i in range(n//2+1)))


def strand(mat, path):
    def ring(x,y,z,r):
        return [(x+cos(t)*r,y+sin(t)*r,z) for t in angles(10)]
    loft(mat, [ring(*point) for point in interpolate(path)], path[0][2]>path[-1][2])


def hair(x,y,z,dx,dy,h):
    strand('pupil',[(x,y,z-.35,.298),(x+dx*.3,y+dy*.3,z+.59*h,.237),
                    (x+dx*1.22,y+dy*1.22,z+h*1.32,.056)])


def drip(x,y,z,length,width=.16,normal=(1,0)):
    strand('pool',[(x-.57*normal[0],y-.57*normal[1],z+.23,width*2.3),(x,y,z,width),
                   (x+.04,y,z-length*.75,width*.5),(x+.04,y,z-length,width)])
    oval('pool',(x+.04,y,z-length),(width*1.48,width*1.48,width*1.97),n=14)


def mound():
    # Bottom to crown. The lobes feed long folds up into the waist.
    profile = [(.01,10,0),(.05,16.2,.85),(.67,17.23,1),(1.32,16.93,1),
               (1.77,15.2,.61),(2.35,13.55,.48),(4,12.38,.4),
               (8,10.16,.30),(12,7.8,.15),(15,5.85,.1),(16.6,3,0),(17,.001,0)]
    def point(t,z,r,lobes):
        wave = cos(7*t+.66*sin(3*t)+.34*sin(5*t)+.39)
        radius = r + lobes*((POOL-17)*(2.56*sqrt(.503+.5*wave)-1.46)+.86*cos(3*t)+.39*sin(5*t))
        swell = min(1,z*.42,max(0,(17-z)*.5))
        radius += swell*(.31*cos(t*5-z*.6)+.19*sin(t*9+z*.32)+.16*sin(t*14-z*.5))
        x = -.65 + z*.135 + radius*cos(t)
        x -= max(0,cos(t))**3 * min(z*1.42, 4.25, r*.52)
        return x, radius*sin(t), (z+.16*swell*sin(t*7-z))*HEIGHT/17
    # Sagging boils around the mantle, in azimuth, height and girth.
    bubbles = [
            (1.39,7.5,3.57),(1.75,12,1.44),(2.14,5.5,2.1),(2.6,10,1.18),
            (3,6,3.74),(3.44,11,1.6),(3.97,7.3,3.86),(4.48,10,1.83),(4.89,6,2.88),
            (1.13,4,1.53),(1.68,3,1.16),(1.91,9,1.21),(2.53,3,1.51),
            (2.25,13,1.52),(2.05,4,.73),(3.38,4,1.28),(3.1,13,1.18),
            (3.68,7,1.43),(4.25,13,1.4),(4.45,5,1.13),(4.95,11,1.35),
            (4.73,3,.87),(5.1,3.9,1.22),(1.33,11.6,.84),(2.74,6.7,.92),
            (3.92,4,.85),(4.28,8,.81),(2.41,11.8,.73),
            (2.7,12.5,.72),(2.36,8,.84),(1.72,6,.87),(1.58,13.7,.66),
            (3.23,10,.7),(3.65,3,.86),(4.66,8.8,.77),(4.64,12.6,1.04),
            (4.22,4.4,.56),(2.82,9.44,.65),(3.76,12.3,.8)]
    def skin_point(t,z,r,lobes):
        # Paint a narrow shadow into the body just under each bubble.
        depth = .92*max(0,1-z/.93)
        for angle,h,size in bubbles:
            if abs(h-z) > 1.6*size or abs(angle-t)*r > 1.65*size:
                continue
            dist = sqrt(((angle-t)*r)**2 + ((z-h)*1.08)**2)/size
            depth = max(depth,.66*exp(-((dist-.91)/.26)**2))
        return (*point(t,z,r,lobes),depth)
    rings = [[skin_point(t,*v) for t in angles(192)] for v in interpolate(profile,6)]
    loft('flank', rings)
    for i,(t,z,r) in enumerate(bubbles):
        a,b = cos(t),sin(t)
        # Seat each boil at the actual height of its fold.
        low,high = next((p,q) for p,q in zip(profile,profile[1:]) if p[0]<=z<=q[0])
        f = (z-low[0])/(high[0]-low[0])
        x,y,_ = point(t,z,low[1]*(1-f)+high[1]*f,low[2]*(1-f)+high[2]*f)
        def wart(u,v,w):
            d = u-.49*w-.18*r
            return x+a*d-b*v, y+b*d+a*v, z+w
        def boil(u,v,w):
            # Paint down into the curved joint and the sagging lower face.
            return (*wart(u,v,w), .91*max(0,min(1,1.34-1.82*u/r-.34*w/r)))
        oval('flank',(0,0,0),(r,r*.95,r*(1+.19*sin(i))),boil,n=32 if r>2 else 18)
        if i in (0,2,6,8):
            drip(*wart(.96*r,0,-.3*r),r*.91,.18,(a,b))
        if i in (0,1,2,4,5,6,7,8,13,18,20,23):
            hair(*wart(.48*r,-.32*r,.78*r),1.06*a-.34*b,1.06*b+.34*a,1.57)
    oval('flank',(5.6,0,13.3),(3.12,3.65,3.8))
    for s in (-1,1):
        oval('flank',(3.4,s*4.3,13.2),(4.2,3.96,3.76))
    hair(6.6,.1,16.8,.44,.39,1.26)


def mouth(s, gape):
    mid = 8.34-.18*s
    height = (4.81-.3*s)*gape
    def local(u,v,depth):
        a = s*YAW+HALF*u
        return (.96+(11+depth)*cos(a)-.30*v*height,
                (11+depth*.47)*sin(a), mid+height*v)
    def ring(r,d):
        def point(t):
            u,v = cos(t),sin(t)
            scallop = .026*sin(7*t+2*s)+.028*sin(5*t)-.015*cos(12*t+s)
            p = local(r*u*(1+scallop*.55),r*v*(1+scallop),d)
            return (*p,.8*max(0,min(1,(r-1.113)*10)))
        return [point(t) for t in angles(80)]
    loft('pit',[ring(.001,-.65),ring(.56,-.52),ring(.91,-.12)],True)
    loft('gum',[ring(*p) for p in interpolate([(.78,-.36),(.84,.12),(.93,.38),(1,.25)])],True)
    loft('lip',[ring(*p) for p in interpolate([(.963,.17),(1.03,.67),(1.115,.72),
                                               (1.183,.18),(1.22,-1.42),(1.18,-5.4)])],True)
    for direction in (-1,1):
        for i,u in enumerate((-.62,-.21,.21,.62)):
            v = sqrt(.85**2-u*u)*direction
            length = (.58+.105*sin(i*4.8+s*3+direction))*(1 if direction>0 else .88)
            # The corner fangs meet sooner on the narrow part of the jaw.
            if i in (0,3):
                length *= .852
            oval('gum',(u,v,.25),(.237,.215,.62),local,n=16)
            def tooth(t,h):
                r = (1-h**1.65)**.84 if h>0 else sqrt(max(0,1-(h/.26)**2))
                return local(u*(1-.25*h*h)+.197*cos(t)*r+.076*h*sin(i*5+s),
                             v-direction*(h*length/gape-.015),.38+.81*r*sin(t)+2.37*h-1.46*h*h)
            loft('ivory', ([tooth(t,h) for t in angles(20)]
                           for h in (-.26,-.20,-.105,0,.15,.3,.5,.72,.94,1)),direction<0)
    for u in (-.37,.43):
        strand('ivory',[local(u,v,d)+(r,) for v,d,r in
                        [(.84,.41,.112),(.56,.39,.054),(-.58,.31,.037),(-.85,.37,.094)]])
    for u in (-.38,.26):
        x,y,z = local(u,-sqrt(1.09**2-u*u),.71)
        drip(x,y,z,.73+(s*u+.4)*1.6,.127)


def eye(s, blink=0):
    def local(x,y,z):
        z += s*y*.27
        x,z = x*.97-z*.24,z*.97+x*.24
        return (5.23+x*.777-y*.63*s, s*SPACING+x*.63*s+y*.777,16.28-.42*s+z)
    # Eyelids roll around the cornea, pinching to a point at the corners.
    def lid(t,k,d):
        y,z = cos(t),sin(t)
        a = 1.1*y
        b = (.466-.451*blink)*z*(1-.28*y*y)-.054*abs(z)*(1-blink)
        u = a*(1-k)+k*1.66*y
        v = b*(1-k)+k*1.66*z
        angle = sqrt(u*u+v*v)
        r = EYE*d
        return local(r*cos(angle),r*sin(angle)*u/angle,r*sin(angle)*v/angle)
    def band(mat,points):
        loft(mat,([lid(t,k,d) for t in angles(64)] for k,d in interpolate(points)),True)
    oval('flank',(-.56,0,0),(EYE,.994*EYE,EYE),local)
    oval('iris',(0,0,0),(.94*EYE,)*3,local)
    band('lip',[(-.05,.912),(.01,1.025),(.09,1.097),(.185,.995)])
    band('flank',[(.185,.995),(.31,1.073),(.53,1.04),(.85,1.02),(1,.96),(1.10,.91)])
    def patch(t,f,depth):
        y,z = .68*cos(t)*f,1.63*sin(t)*f
        return local(sqrt((depth*EYE)**2-y*y-z*z),y,z-.07)
    # Turn the edge of the slit back into the amber.
    loft('pupil',([patch(t,f,d) for t in angles(24)]
                  for f,d in ((.001,.961),(.6,.961),(1,.961),(1,.90))),True)
    oval('ivory', (3.016,-.57,.53),(.16,.25,.19),local,n=16)
    hair(*local(-.8,0,3.06),-.89,.35*s,1.53)
    hair(*local(-.8,.75*s,2.98),-.13,1.08*s,1.02)


def build():
    global keys, mesh, root
    mats = palette()
    keys = list(mats)
    mesh = bpy.data.meshes.new("Slime")
    root = bpy.data.objects.new("Slimeattikus",mesh)
    bpy.context.scene.collection.objects.link(root)
    for mat in mats.values():
        mesh.materials.append(mat)
    return root


def pose(row_name, phase):
    global verts, faces, indices, creases
    # The painting holds the left cheek through c22 before turning away.
    # Follow the turn with a smooth asymmetric yaw, including at the wrap.
    if root.parent and not root.animation_data:
        driver = root.driver_add("rotation_euler",2).driver
        yaw = driver.variables.new()
        yaw.name = "heading"
        yaw.type = "SINGLE_PROP"
        yaw.targets[0].id = root.parent
        yaw.targets[0].data_path = "rotation_euler[2]"
        driver.expression = "0.96*((1+cos(heading+4.11))*0.5)**3"
    verts, faces, indices, creases = [], [], [], []
    # Deform in rest space so the crest can overtake the spreading foot.
    twist = sway = blink = chew = shift = 0
    if row_name == "attack":
        length,width,lift,lean,gape,shift = [
            (1.145,1.096,.622,-.056,.85,-.45),
            (1.01,.94,1.30,-.188,1.083,.34),
            (1.09,.995,.97,.427,.99,.86),
            (1.22,1.115,.564,.096,.88,.53),
            (1.05,1.015,1.034,-.022,1,.15),
        ][round(phase*5)]
    elif row_name == "walk":
        length,width,lift,lean,gape = [
            (1.105,1.115,.802,.03,.94),
            (.986,.99,1.035,.095,1),
            (.899,.885,1.151,-.05,1.04),
        ][round(phase*6)%3]
        sway = .72*cos(tau*phase)
        twist = .075*sin(tau*phase+.46)
        shift = -.42*sin(2*tau*phase)
    else:
        breath = sin(tau*phase)
        length = width = 1-.025*breath
        lift = 1+.058*breath
        lean = .023*sin(2*tau*phase)
        sway = .56*breath
        twist = .098*(1-cos(tau*phase))
        chew = .13*sin(2*tau*phase)+.035*breath
        gape = 1-.28*abs(chew)
        blink = (0,0,0,.13,1,.16,0,0)[round(phase*8)%8]
    mound()
    for s in (-1,1):
        mouth(s,gape+s*chew)
        eye(s,blink)

    def flow(x,y,z):
        weight = min(1,z/13)
        angle = twist*weight
        u,v = x*cos(angle)-y*sin(angle), x*sin(angle)+y*cos(angle)
        if row_name == "attack" and round(phase*5)==1:
            # Draw the front up off the puddle without pulling up the back.
            z += min(1,max(0,(z-1.5)*.9))*max(0,min(1,(x-3)*.14))*max(0,1.98-.129*z)
        return ((length*u+shift+z*lean)*.1, (width*v+sway*weight)*.1, .088*z*lift)
    points = [flow(*p) for p in verts]
    if not mesh.vertices:
        mesh.from_pydata(points,[],faces)
        mesh.attributes.new("crease","FLOAT","POINT").data.foreach_set("value",creases)
        mesh.polygons.foreach_set("material_index",indices)
        mesh.polygons.foreach_set("use_smooth",[True]*len(faces))
    else:
        mesh.vertices.foreach_set("co",[v for p in points for v in p])
    mesh.update()
