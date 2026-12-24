"""Slimeattikus mini. Model space shared with C17, +X through the bridge of the nose."""
from math import sin, cos, pi, tau, sqrt, exp
import bpy
import paint

# Puddle radius, crown, eye radius and spacing, mouth angle and half-width.
POOL, HEIGHT = 19, 17
EYE, SPACING = 3.81, 4.7
YAW, HALF = .61, .521


def rgb(code):
    return tuple(((v/255+.055)/1.055)**2.4 for v in bytes.fromhex(code))


def palette():
    def wash(tag, shadow, mid, sun, shine=0):
        mat = paint.skin(tag, rgb(sun), rgb(mid), rgb(shadow), mottling=.10, crease=.96)
        shader = mat.node_tree.nodes["Principled BSDF"]
        if shine:
            shader.inputs["Roughness"].default_value = .188
            shader.inputs["Specular IOR Level"].default_value = shine
        # Freckles collect in the lower washes. Leave the main planes clear.
        if tag in ("Olive", "Lip"):
            shader.inputs["Specular Tint"].default_value = (.75,1,.07,1)
            node, mix = paint._brushes(mat.node_tree)
            uv = node("TexCoord", {}, "Generated")
            spots = node("TexNoise", {"Vector": uv, "Scale": 28, "Detail": 1.6})
            weight = node("MapRange", {"Value": spots, "From Min": .61, "From Max": .72,
                                       "To Max": .68}, interpolation_type="SMOOTHSTEP")
            for channel in ("Emission Color","Base Color"):
                plug = shader.inputs[channel]
                old = plug.links[0].from_socket
                mat.node_tree.links.new(mix(old, (.009,.02,.001,1), weight),plug)
            # Short, bright wet planes over deep contact shadows.
            for part in mat.node_tree.nodes:
                if part.type == "AMBIENT_OCCLUSION":
                    part.inputs["Distance"].default_value = .27
                if part.type == "MAP_RANGE" and .47 < part.inputs["From Min"].default_value < .49:
                    part.inputs["From Min"].default_value = .565
                    part.inputs["From Max"].default_value = .98
            # Break the reflections into short dabs over each convex fold.
            normal = node("NewGeometry", {}, "Normal")
            incidence = node("VectorMath", {0: normal, 1: (-.29, -.729, .62)},
                             "Value", operation="DOT_PRODUCT")
            glint = node("MapRange", {"Value": incidence, "From Min": .967, "From Max": 1,
                                      "To Max": .61}, interpolation_type="SMOOTHSTEP")
            pigment = shader.inputs["Emission Color"]
            sheen = mix(pigment.links[0].from_socket, (1.33, 1.6, .37, 1), glint)
            mat.node_tree.links.new(sheen, pigment)
            # Let the wet sheen break up on the crown, fading into matte olive
            # at ground level where horizontal lobes would mirror the sky.
            z = node("SeparateXYZ", {"Vector": uv}, "Z")
            gloss = node("MapRange", {"Value": z, "From Min": .08, "From Max": .17})
            # Keep the painted highlights but suppress grazing reflections.
            glaze = shader.inputs["Emission Color"].links[0].from_socket
            puddle = node("Emission", {"Color": glaze, "Strength": 1.54})
            surface = node("MixShader", {0: gloss, 1: puddle, 2: shader.outputs[0]})
            mat.node_tree.links.new(surface, mat.node_tree.nodes["Material Output"].inputs["Surface"])
        return mat
    return dict(
        flank=wash("Olive", "122905", "538e02", "caff16", .49),
        pool=wash("Thin slime", "334604", "668c13", "c8ef43", .22),
        lip=wash("Lip", "0c2006", "4b710b", "b6e332", .18),
        gum=wash("Gum", "5d2929", "702e32", "c9776e"),
        ivory=wash("Fang", "724330", "caa677", "fff1d0"),
        pit=wash("Gullet", "120706", "1d0b08", "31120c"),
        iris=wash("Amber", "522401", "ff7500", "ffbd20", .35),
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
    strand('pupil',[(x,y,z-.35,.21),(x+dx*.3,y+dy*.3,z+.59*h,.147),
                    (x+dx*1.22,y+dy*1.22,z+h*1.32,.056)])


def drip(x,y,z,length,width=.16,normal=(1,0)):
    strand('pool',[(x-.57*normal[0],y-.57*normal[1],z+.23,width*2.3),(x,y,z,width),
                   (x+.04,y,z-length*.75,width*.5),(x+.04,y,z-length,width)])
    oval('pool',(x+.04,y,z-length),(width*1.48,width*1.48,width*1.97),n=14)


def mound():
    # Bottom to crown. The lobes feed long folds up into the waist.
    profile = [(.01,10,0),(.05,16.2,.85),(.67,17.23,1),(1.32,16.93,1),
               (1.77,15.2,.61),(2.35,13.55,.48),(4,13.14,.42),
               (8,12.07,.32),(12,9.73,.18),(15,6.91,.1),(16.6,3,0),(17,.001,0)]
    def point(t,z,r,lobes):
        wave = cos(7*t+.66*sin(3*t)+.34*sin(5*t)+.39)
        radius = r + lobes*((POOL-17)*(2.56*sqrt(.503+.5*wave)-1.46)+.86*cos(3*t)+.39*sin(5*t))
        swell = min(1,z*.42,max(0,(17-z)*.5))
        radius += swell*(.31*cos(t*5-z*.6)+.19*sin(t*9+z*.32)+.16*sin(t*14-z*.5))
        x = -.95 + z*.122 + radius*cos(t)
        x -= max(0,cos(t))**1.35 * min(z*1.55, 4.8, r*.55)
        return x, radius*sin(t), (z+.16*swell*sin(t*7-z))*HEIGHT/17
    # Sagging boils around the mantle, in azimuth, height and girth.
    bubbles = [
        (1.46,7.8,3.92),(1.89,12,1.76),(2.26,6.4,2.84),(2.61,10.8,1.48),
        (3,6.4,3.91),(3.48,11.4,1.97),(3.97,7.2,3.98),(4.58,11.4,2.24),
        (4.85,6.7,3.26),(1.24,4,1.62),(1.86,3,1.32),(1.99,9,1.09),
        (2.58,3,1.23),(2.3,13,1.4),(3.38,3.9,1.28),(3.07,13.5,1.14),
        (3.64,6.1,1.12),(4.44,4.3,1.38),(4.2,13.1,1.2),(5.07,3.7,1.33)]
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
        if i in (0,2,4,6,7):
            hair(*wart(.48*r,-.32*r,.78*r),1.06*a-.34*b,1.06*b+.34*a,1.18)
    oval('flank',(5.6,0,13.3),(3.12,3.65,3.8))
    for s in (-1,1):
        oval('flank',(3.4,s*4.3,13.2),(4.2,3.96,3.76))
    hair(6.6,.1,16.8,.44,.39,1.26)


def mouth(s, gape):
    mid = 8.34-.18*s
    height = (5.09-.22*s)*gape
    def local(u,v,depth):
        a = s*YAW+HALF*u
        return (1.29+(11+depth)*cos(a)-.32*v*height,
                (11+depth*.78)*sin(a), mid+height*v)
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
        for i,u in enumerate((-.552,0,.552)):
            v = sqrt(.85**2-u*u)*direction
            length = (.627+.106*sin(i*4.8+s*3+direction))*(1 if direction>0 else .88)
            # The corner fangs meet sooner on the narrow part of the jaw.
            if i != 1:
                length *= .836
            oval('gum',(u,v,.25),(.28,.215,.55),local,n=16)
            def tooth(t,h):
                r = (1-h**1.43)**.87 if h>0 else sqrt(max(0,1-(h/.26)**2))
                return local(u*(1-.25*h*h)+.242*cos(t)*r+.076*h*sin(i*5+s),
                             v-direction*(h*length/gape-.015),.38+.81*r*sin(t)+2.37*h-1.46*h*h)
            loft('ivory', ([tooth(t,h) for t in angles(20)]
                           for h in (-.26,-.20,-.105,0,.15,.3,.5,.72,.94,1)),direction<0)
    for u in (-.37,.43):
        strand('ivory',[local(u,v,d)+(r,) for v,d,r in
                        [(.87,.04,.09),(.61,.36,.053),(-.61,.35,.044),(-.87,.03,.084)]])
    for u in (-.38,.26):
        x,y,z = local(u,-sqrt(1.09**2-u*u),.71)
        drip(x,y,z,.73+(s*u+.4)*1.6,.127)


def eye(s, blink=0):
    def local(x,y,z):
        z += s*y*.27
        x,z = x*.97-z*.24,z*.97+x*.24
        return (5.23+x*.777-y*.63*s, s*SPACING+x*.63*s+y*.777,16.98-.41*s+z)
    # Eyelids roll around the cornea, pinching to a point at the corners.
    def lid(t,k,d):
        y,z = cos(t),sin(t)
        a = 1.1*y
        b = (.534-.52*blink)*z*(1-.28*y*y)-.054*abs(z)*(1-blink)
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
        y,z = .91*cos(t)*f,2.02*sin(t)*f
        return local(sqrt((depth*EYE)**2-y*y-z*z),y,z-.07)
    # Turn the edge of the slit back into the amber.
    loft('pupil',([patch(t,f,d) for t in angles(24)]
                  for f,d in ((.001,.961),(.6,.961),(1,.961),(1,.90))),True)
    oval('ivory', (3.49,-.75,.68),(.12,.31,.24),local,n=16)
    hair(*local(-.8,0,3.56),-.89,.35*s,1.08)
    hair(*local(-.8,.75*s,3.47),-.13,1.08*s,0.78)


def build():
    global keys, mesh, root
    mats = palette()
    keys = list(mats)
    mesh = bpy.data.meshes.new("Slime")
    root = bpy.data.objects.new("Slimeattikus mini",mesh)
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
        driver.expression = "1.18*((1+cos(heading+4.35))*.5)**3 - .27*((1+cos(heading+5.43))*.5)**10"
    verts, faces, indices, creases = [], [], [], []
    # Deform in rest space so the crest can overtake the spreading foot.
    twist = sway = blink = chew = shift = spring = 0
    if row_name == "attack":
        length,width,lift,lean,gape,shift = [
            (1.143,1.10,.605,-.094,.875,-.55),
            (.986,.917,1.34,-.226,1.104,.21),
            (1.093,1.003,.942,.495,1.04,.86),
            (1.20,1.139,.544,.135,.905,.53),
            (1.05,1.015,1.034,-.022,1,.15),
        ][round(phase*5)]
    elif row_name == "walk":
        # The two rebounds alternate shoulders. Let the skirt leave
        # the ground briefly while the top is still travelling forward.
        length,width,lift,lean,gape,spring = [
            (1.093,1.095,.80,.04,.93,0),
            (.959,.961,1.021,.134,1.02,.75),
            (.875,.88,1.159,-.078,1.07,1.39),
        ][round(phase*6)%3]
        sway = .99*cos(tau*phase)
        twist = .116*sin(tau*phase+.46)
        shift = -.64*sin(2*tau*phase)
    else:
        breath = sin(tau*phase)
        length = width = 1-.031*breath
        lift = 1+.069*breath
        lean = .023*sin(2*tau*phase)
        sway = .74*breath
        twist = .122*(1-cos(tau*phase))
        chew = .133*sin(2*tau*phase)+.036*breath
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
        return ((length*u+shift+z*lean-.91)*.1, (.967*width*v+sway*weight)*.1, .096*(z*lift+spring))
    points = [flow(*p) for p in verts]
    if not mesh.vertices:
        mesh.from_pydata(points,[],faces)
        mesh.attributes.new("crease","FLOAT","POINT").data.foreach_set("value",creases)
        mesh.polygons.foreach_set("material_index",indices)
        mesh.polygons.foreach_set("use_smooth",[True]*len(faces))
    else:
        mesh.vertices.foreach_set("co",[v for p in points for v in p])
    mesh.update()
