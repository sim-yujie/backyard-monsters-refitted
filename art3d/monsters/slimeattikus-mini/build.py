"""Slimeattikus mini. Model space shared with C17, +X through the bridge of the nose."""
from math import sin, cos, pi, tau, sqrt, exp
import bpy
import paint

# Eye radius and spacing, mouth angle and half-width.
EYE, SPACING = 3.81, 4.7
YAW, HALF = .61, .521


def rgb(code):
    return tuple(((v/255+.055)/1.055)**2.4 for v in bytes.fromhex(code))


def palette():
    def wash(tag, shadow, mid, sun, shine=0):
        joint = rgb("344b0f") if tag in ("Olive", "Lip", "Thin slime") else None
        mat = paint.skin(tag, rgb(sun), rgb(mid), rgb(shadow), mottling=.12,
                         crease=.96, crease_color=joint)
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
                mat.node_tree.links.new(mix(old, (*rgb("304607"),1), weight),plug)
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
                                      "To Max": .45}, interpolation_type="SMOOTHSTEP")
            pigment = shader.inputs["Emission Color"]
            sheen = mix(pigment.links[0].from_socket, (1.33, 1.6, .37, 1), glint)
            mat.node_tree.links.new(sheen, pigment)
            # Let the wet sheen break up on the crown, fading into matte olive
            # at ground level where horizontal lobes would mirror the sky.
            z = node("SeparateXYZ", {"Vector": uv}, "Z")
            gloss = node("MapRange", {"Value": z, "From Min": .08, "From Max": .17})
            # Keep the painted highlights but suppress grazing reflections.
            glaze = shader.inputs["Emission Color"].links[0].from_socket
            puddle = node("Emission", {"Color": glaze, "Strength": 1.22})
            surface = node("MixShader", {0: gloss, 1: puddle, 2: shader.outputs[0]})
            mat.node_tree.links.new(surface, mat.node_tree.nodes["Material Output"].inputs["Surface"])
        return mat
    return dict(
        flank=wash("Olive", "314708", "538e02", "caff16", .36),
        pool=wash("Thin slime", "334604", "668c13", "c8ef43", .22),
        lip=wash("Lip", "263906", "4b710b", "b6e332", .18),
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
    start = len(verts)
    # Round shoulders taper into low, spreading puddle tongues.
    profile = [(.01,10,0),(.09,14.6,.85),(.79,15.5,1),(1.46,15.14,1),
               (1.94,14.05,.71),(2.65,12.97,.48),(4,12.14,.28),
               (8,10.78,.13),(12,9.12,.06),(15,6.65,0),(16.8,3.9,0),(17.4,1.9,0),(17.5,.001,0)]
    def point(t,z,r,lobes):
        wave = cos(7*t+.52*sin(3*t)+.31*sin(5*t)+.39)
        radius = r + lobes*(1.5*(2.56*sqrt(.503+.5*wave)-1.46)+.62*cos(3*t)+.34*sin(5*t))
        swell = min(1,z*.42,max(0,(17.5-z)*.5))
        radius += swell*(.22*cos(t*5-z*.35)+.12*sin(t*9+z*.32))
        x = -.47 + z*.082 + radius*cos(t)
        x -= max(0,cos(t))**2 * min(z*1.42, 4.75, r*.52)
        return x, radius*sin(t), z+.12*swell*sin(t*7-z)
    # Overlapping tiers of boils, in azimuth, height and girth.
    bubbles = [
        (1.88,7.48,3.68),(1.62,12.12,2.82),(2.28,5.1,2.74),(2.44,10,3.48),
        (2.99,6.1,3.8),(3.21,12,3.15),(3.77,7.9,3.86),(4.28,11.6,3.08),(4.82,6.8,3.22),
        (1.5,3.56,1.95),(1.97,3.4,1.24),(2.06,9.7,1.56),(2.6,3.2,1.38),
        (2.29,14,2.56),(2.11,5.9,1.23),(3.48,4.3,2.1),(2.82,15.8,1.74),
        (3.56,11.2,1.52),(3.82,14.1,2.66),(4.31,5.6,2.45),(5.01,11.4,2.35),
        (4.7,3.2,1.16),(5.14,3.9,1.65),(1.35,12.6,1.62),(2.63,6.1,1.32),
        (3.96,3.8,1.37),(4.26,8.6,1.38),(2.08,11.8,1.05),
        (2.89,10.4,1.24),(2.18,7.9,1.13),(1.96,6.3,1.1),(1.78,15.2,1.56),
        (3.32,8.7,1.27),(3.71,3,1.03),(4.6,9.7,1.48),(4.59,13.7,1.54),
        (4.46,3.9,1.06),(2.78,8.8,.92),(3.44,15.4,1.41)]
    def skin_point(t,z,r,lobes):
        # Paint a narrow shadow into the body just under each bubble.
        depth = .92*max(0,1-z/.93)
        skirt = 0
        for angle,h,size in bubbles:
            if abs(h-z) > 1.6*size or abs(angle-t)*r > 1.65*size:
                continue
            dist = sqrt(((angle-t)*r)**2 + ((z-h)*1.08)**2)/size
            depth = max(depth,.66*exp(-((dist-.91)/.26)**2))
            # Broad roots carry the weight of the low boils into the foot.
            if size > 2 and h < 8:
                skirt = max(skirt, size*.38*exp(-1.7*dist**2))
        return (*point(t,z,r+skirt,lobes),depth)
    rings = [[skin_point(t,*v) for t in angles(192)] for v in interpolate(profile,6)]
    loft('flank', rings)
    for i,(t,z,r) in enumerate(bubbles):
        a,b = cos(t),sin(t)
        # Seat each boil at the actual height of its fold.
        low,high = next((p,q) for p,q in zip(profile,profile[1:]) if p[0]<=z<=q[0])
        f = (z-low[0])/(high[0]-low[0])
        x,y,_ = point(t,z,low[1]*(1-f)+high[1]*f,low[2]*(1-f)+high[2]*f)
        def wart(u,v,w):
            d = u-.19*w-.24*r
            return x+a*d-b*v, y+b*d+a*v, z+w
        def boil(u,v,w):
            # Paint down into the curved joint and the sagging lower face.
            return (*wart(u,v,w), .91*max(0,min(1,1.29-1.82*u/r-.90*w/r)))
        oval('flank',(0,0,0),(r,r*.95,r*(1+.09*sin(i))),boil,n=32 if r>2 else 18)
        if i in (0,2,6,8):
            drip(*wart(.96*r,0,-.3*r),r*.91,.18,(a,b))
        if i in (0,1,2,4,5,6,7,8,13,18,20,23):
            hair(*wart(.48*r,-.32*r,.78*r),1.06*a-.34*b,1.06*b+.34*a,1.57)
    # Fill out the shoulders and crown behind the larger eyes.
    verts[start:] = [(1.10*x,1.09*y,1.10*z) for x,y,z in verts[start:]]
    oval('flank',(5.6,0,13.3),(3.12,3.65,3.8))
    for s in (-1,1):
        oval('flank',(3.4,s*4.3,13.2),(4.2,3.96,3.76))
    hair(6.6,.1,16.8,.44,.39,1.26)


def mouth(s, gape, side=False):
    mid = 8.05 if side else 8.34-.18*s
    height = (4.38 if side else 5.09-.22*s)*gape

    def local(u,v,depth):
        if side:
            # A slit curling around the left cheek. The outer fang leans
            # out over the lip, the lower fang slides behind it on closing.
            z = v*height
            d = depth-.43*u*u
            return (3.91-2.3*u+.58*d-.26*z,
                    12.62+1.60*u+.81*d-.20*z, mid+z)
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
        positions = (-.552,0,.552)
        if side:
            positions = (-.38,.34) if direction>0 else (.02,)
        for i,u in enumerate(positions):
            v = sqrt(.85**2-u*u)*direction
            if side:
                length = (.61,.80)[i] if direction>0 else .7
                width = .335 if direction>0 else .39
            else:
                width = .242
                length = (.627+.106*sin(i*4.8+s*3+direction))*(1 if direction>0 else .88)
                # The corner fangs meet sooner on the narrow part of the jaw.
                if i != 1:
                    length *= .836
            oval('gum',(u,v,.25),(width*1.2,.215,.62),local,n=16)
            def tooth(t,h):
                r = (1-h**1.43)**.87 if h>0 else sqrt(max(0,1-(h/.26)**2))
                return local(u*(1-.25*h*h)+width*cos(t)*r+.076*h*sin(i*5+s),
                             v-direction*(h*length/gape-.015),.38+.81*r*sin(t)+2.37*h-1.46*h*h
                             + (direction*.65*h if side else 0))
            loft('ivory', ([tooth(t,h) for t in angles(20)]
                           for h in (-.26,-.20,-.105,0,.15,.3,.5,.72,.94,1)),direction<0)
    for u in ((-.32,) if side else (-.37,.43)):
        strand('ivory',[local(u,v,d)+(r,) for v,d,r in
                        [(.83,.20,.09),(.56,.39,.054),(-.58,.31,.037),(-.83,.18,.084)]])
    for u in ((.34,) if side else (-.38,.26)):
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
    attack = round(phase*5) if row_name == "attack" else None
    root["dive"] = .29 if attack == 2 else 0.
    # The windup echoes the flattened landing with less squash.
    root["landing"] = {0: .055, 3: .385}.get(attack, 0.)
    if root.parent and not root.animation_data:
        # The painting holds the left cheek through c22 before turning away.
        # Foreshorten the dive as the face goes over the far edge.
        yaw = root.driver_add("rotation_euler",2).driver
        squash = root.driver_add("scale",2).driver
        for driver in (yaw,squash):
            angle = driver.variables.new()
            angle.name = "heading"
            angle.type = "SINGLE_PROP"
            angle.targets[0].id = root.parent
            angle.targets[0].data_path = "rotation_euler[2]"
        for name in ("dive","landing"):
            amount = squash.variables.new()
            amount.name = name
            amount.type = "SINGLE_PROP"
            amount.targets[0].id = root
            amount.targets[0].data_path = f'["{name}"]'
        yaw.expression = "1.24*((1+cos(heading+4.34))*.5)**3"
        # Hold the cheeks higher on the oblique views of the bite and splat.
        squash.expression = ("1+dive*(-((1+cos(heading+5.20))*.5)**4"
                             "+.41*((1+cos(heading+2.79))*.5)**6"
                             "+.34*((1+cos(heading+.89))*.5)**14)"
                             "+landing*(-.74*((1+cos(heading+5.37))*.5)**6"
                             "+((1+cos(heading+2.92))*.5)**9"
                             "+.60*((1+cos(heading+.91))*.5)**22)")
    verts, faces, indices, creases = [], [], [], []
    # Deform in rest space so the crest can overtake the spreading foot.
    twist = sway = blink = chew = shift = spring = 0
    if row_name == "attack":
        side_gape = (.78,.96,1.12,.74,.91)[attack]
        length,width,lift,lean,gape,shift = [
            (1.143,1.10,.605,-.094,.875,-.55),
            (.986,.917,1.34,-.046,1.104,.32),
            (1.12,1.004,.962,.24,1.04,.4),
            (1.27,1.12,.523,.10,.905,.26),
            (1.05,1.015,1.034,-.022,1,.15),
        ][attack]
    elif row_name == "walk":
        # The two rebounds alternate shoulders. Let the skirt leave
        # the ground briefly while the top is still travelling forward.
        length,width,lift,lean,gape,spring = [
            (1.093,1.095,.80,.04,.93,0),
            (.959,.961,1.061,.134,1.02,.75),
            (.895,.90,1.159,-.078,1.07,.91),
        ][round(phase*6)%3]
        side_gape = .91+.19*sin(tau*phase+1.17)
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
        side_gape = .9+.22*cos(tau*phase-.5)
    mound()
    mouth(1,side_gape,side=True)
    for s in (-1,1):
        mouth(s,gape+s*chew)
        eye(s,blink)

    def flow(x,y,z):
        weight = min(1,z/13)
        angle = twist*weight
        u,v = x*cos(angle)-y*sin(angle), x*sin(angle)+y*cos(angle)
        if attack == 1:
            # Draw the front up off the puddle without pulling up the back.
            z += min(1,max(0,(z-1.5)*.9))*max(0,min(1,(x-3)*.14))*max(0,1.98-.129*z)
        return ((length*u+shift+z*lean-.42)*.1, (.967*width*v+1.3+sway*weight)*.1, .096*(z*lift+spring))
    points = [flow(*p) for p in verts]
    if not mesh.vertices:
        mesh.from_pydata(points,[],faces)
        mesh.attributes.new("crease","FLOAT","POINT").data.foreach_set("value",creases)
        mesh.polygons.foreach_set("material_index",indices)
        mesh.polygons.foreach_set("use_smooth",[True]*len(faces))
    else:
        mesh.vertices.foreach_set("co",[v for p in points for v in p])
    mesh.update()
