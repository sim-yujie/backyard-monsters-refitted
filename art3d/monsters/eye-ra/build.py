"""Eye-ra. Local distances are in battle pixels."""
from math import cos, sin, pi, tau, radians
import bpy
from paint import skin


def rgb(value):
    def linear(c):
        return c / 12.92 if c <= .04045 else ((c + .055) / 1.055)**2.4
    return tuple(linear(i/255) for i in bytes.fromhex(value))


def link(name, data, parent):
    ob = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(ob)
    ob.parent = parent
    return ob


def surface(name, parent, rings, n, material):
    mesh = bpy.data.meshes.new(name)
    faces = []
    for j in range(len(rings)-1):
        for i in range(n):
            a, b = j*n+i, j*n+(i+1)%n
            faces.append((a, b, b+n, a+n))
    mesh.from_pydata([point(a*tau/n) for point in rings for a in range(n)], [], faces)
    mesh.materials.append(material)
    for f in mesh.polygons:
        f.use_smooth = True
    mesh.update()
    return link(name, mesh, parent)


def wet(mat, gloss, roughness, glints=False):
    shader = mat.node_tree.nodes['Principled BSDF']
    shader.inputs['Specular IOR Level'].default_value = gloss
    shader.inputs['Roughness'].default_value = roughness
    if glints:
        # Scarlets in the penumbra, with little hot glints on the upper ridges.
        from paint import _brushes
        tree = mat.node_tree
        node, mix = _brushes(tree)
        color = shader.inputs["Emission Color"].links[0].from_socket
        normal = node("NewGeometry", {}, "Normal")
        facing = node("VectorMath", {0:normal,1:(-.41,-.71,.57)}, "Value", operation="DOT_PRODUCT")
        glint = node("MapRange", {"Value":facing, "From Min":.976,"From Max":1.0,
                                  "To Max":.68}, interpolation_type="SMOOTHSTEP")
        tree.links.new(mix(color,(1.6,.82,.55,1),glint),shader.inputs["Emission Color"])
    return mat


def eyeball(parent):
    import numpy as np
    from paint import _brushes
    cream = skin("Ivory", rgb("fff8ed"), rgb("ffcca4"), rgb("eb8a64"), mottling=.04)
    tree = cream.node_tree
    node, mix = _brushes(tree)
    shader = tree.nodes["Principled BSDF"]
    normal = node("NewGeometry", {}, "Normal")
    def dot(d):
        return node("VectorMath", {0:normal, 1:d}, "Value", operation="DOT_PRODUCT")
    def ramp(v, low, high):
        return node("MapRange", {"Value":v, "From Min":low, "From Max":high},
                    interpolation_type="SMOOTHSTEP")

    # Paint the peach terminator separately from the warm crown of the eye.
    altitude = dot((-.10, -.32, .94))
    base = mix((*rgb("b53e29"),1), (*rgb("ffa56b"),1), ramp(altitude,-.38,.24))
    base = mix(base, (*rgb("fff8ed"),1), ramp(altitude,.32,.97))
    base = mix(base, shader.inputs["Emission Color"].links[0].from_socket, .19)
    side = ramp(dot((0,-.946,.326)),.0,.59)
    base = mix(mix(base, (*rgb("df5a30"),1),.35),base,side)
    veins = node("Attribute", {}, "Fac", attribute_name="veins")
    base = mix(base, (*rgb("b22c24"),1), veins)
    iris = node("Attribute", {}, "Color", attribute_name="pigment")
    mask = node("Attribute", {}, "Alpha", attribute_name="pigment")
    base = mix(base, iris, mask)
    gleam = ramp(dot((-.39,-.38,.839)),.978,.999)
    base = mix(base, (1.45,1.38,1.26,1), gleam)
    tree.links.new(mix(base, (.16,.16,.16,1), 1, "MULTIPLY"), shader.inputs["Base Color"])
    tree.links.new(base, shader.inputs["Emission Color"])
    shader.inputs["Emission Strength"].default_value = .82

    # More latitude rings near the lens to resolve the limbus and the fibres.
    angles = np.r_[np.linspace(0,.56,87),np.linspace(.58,pi,142)]
    count = 288
    def globe(t):
        x = 5*cos(t)+.27*max(0,1-(t/.56)**2)**2
        return lambda a: (x,5*sin(t)*cos(a),-5*sin(t)*sin(a))
    eye = surface("Globe",parent,[globe(t) for t in angles],count,cream)
    mesh = eye.data
    t,a = np.meshgrid(angles, np.arange(count)*tau/count, indexing='ij')
    y,z = np.sin(t)*np.cos(a), -np.sin(t)*np.sin(a)
    u = (t-.223)/.325
    ray = a+.025*np.sin(5*a+u*3)+.012*np.sin(27*a-u*6)
    fibres = (.40*np.sin(39*ray+u*2)+.32*np.cos(66*ray-5*u)+
              .24*np.sin(109*a+u*2)+.20*np.sin(14*a+u*4))
    wash = np.clip(.98-.83*u+.38*fibres+.23*np.cos(9*u)-.42*z,0,1)
    def tint(c):
        return np.array(rgb(c))
    color = tint("8c2906")+(tint("ff9213")-tint("8c2906"))*wash[...,None]**1.6
    def glaze(value, weight):
        color[:] += (tint(value)-color)*np.clip(weight,0,1)[...,None]
    glaze("ffda68",(.19-u+.08*fibres)*4)
    glaze("461500",(u-.75+.08*fibres)*4)
    glaze("0a0502",(.005-u)*38)
    glaze("382c1c",(-z-.04)*2*(u<0))
    # Broad wet reflection rolling off into a pinpoint on the iris.
    spot = ((y+.064)/.108)**2+((z-.155)/.156)**2
    color += (1.53*np.exp(-spot*2.22)+.08*np.exp(-spot*.69))[...,None]
    ink = np.dstack((color,np.clip((.552-t)*120,0,1)))
    mesh.color_attributes.new(name="pigment",type="FLOAT_COLOR",domain="POINT").data.foreach_set(
        "color",ink.astype("f").ravel())

    # Capillaries branch out of the socket and peter out before the iris.
    lat = np.arcsin(z)
    lon = np.arctan2(y,np.cos(t))
    veins = np.zeros_like(lat)
    def stroke(start, direction, k, length, strength):
        height = (lat+.62)/length
        line = start+direction*height+.059*np.sin(9*lat+k)+.019*np.sin(32*lat+k*4)+.009*np.sin(56*lat-k)
        distance = (lon-line+pi)%tau-pi
        width = .019+.017*np.clip(1-height,0,1)
        return strength*np.exp(-(distance/width)**2)*np.clip(1-height,0,1)
    for i in range(10):
        start = .89+i*.49
        drift = .39*sin(3.75*i+.3)
        length = 1.47+.41*sin(2*i)
        veins += stroke(start,drift,i,length,.9)
        veins += stroke(start+.18,drift-.52,i,length*.81,.56)
    mesh.attributes.new("veins","FLOAT","POINT").data.foreach_set(
        "value",np.minimum(.68,veins*1.28).astype("f").ravel())


def build():
    global root, cup, gaze, foot, lids, drops
    root = link("Eye-ra", None, None)
    cup = link("Socket", None, root)
    swivel = link("Peripheral gaze", None, cup)
    gaze = link("Look", None, swivel)
    # Track the viewer a little longer through the rear three-quarter views.
    driver = swivel.driver_add("rotation_euler", 2).driver
    angle = driver.variables.new()
    angle.name = "turn"
    angle.type = "TRANSFORMS"
    angle.targets[0].id = root
    angle.targets[0].transform_type = "ROT_Z"
    driver.expression = "-0.53*cos(turn)*max(0,sin(turn)) - 0.07*cos(turn)"
    red = wet(skin("Crimson",rgb("ee3a22"),rgb("ae0a08"),rgb("560406"),
                   mottling=.09,crease_color=rgb("400306")), .115, .26, glints=True)
    pink = wet(skin("Lid",rgb("ff9578"),rgb("df503a"),rgb("ad3428"),mottling=.10), .19, .28)
    eyeball(gaze)
    lids = surface("Blink", cup, [lambda a:(0,0,0)]*43, 160, pink)
    lids.data.attributes.new("crease","FLOAT","POINT").data.foreach_set(
        "value",[max(0,(j-39)/3) for j in range(43) for i in range(160)])
    def lip(t):
        def point(a):
            gather = .013*sin(104*a+sin(22*a)+.5*sin(t))+.047*sin(16*a+t)
            r = 4.98+(.66+gather)*cos(t)+.052*sin(5*a)
            dip = max(0,-cos(a))**2
            r -= .68*dip
            return r*cos(a),r*sin(a),-1.88+(.69+gather)*sin(t)+.067*cos(7*a)-1.24*dip
        return point
    surface("Lip",cup,[lip(tau*j/36) for j in range(37)],432,pink)
    foot = surface("Mantle",root,[lambda a:(0,0,0)]*len(PROFILE),N,red)
    foot.data.attributes.new("crease","FLOAT","POINT").data.foreach_set(
        "value",[p[3] for p in PROFILE for i in range(N)])
    foot.modifiers.new('Round','SUBSURF').render_levels = 1
    drops = []
    for i in range(18):
        a = (i+.05+.12*sin(8*i))*tau/18
        bead = surface("Runlet",root,[lambda a:(0,0,0)]*len(BEAD),18,red)
        drops.append((a,bead))
    return root


# Thickened end, narrow waist and a flared attachment under the upper fold.
BEAD = [(0,0),(.63,.06),(.95,.15),(1,.24),(.91,.33),(.69,.46),(.6,.60),
        (.69,.73),(1.05,.86),(1.16,.95),(1.22,1.02),(0,1.05)]


def drips(coords):
    for a,bead in drops:
        j = 3*(19*N+round(a*N/tau))
        x,y,z = coords[j:j+3]
        size = .315+.103*cos(11*a)
        length = min(1.22+.45*sin(13*a),.47*z)
        verts = []
        for r,t in BEAD:
            # Tuck the root into the ridge, bulge outward clear of the lower frill.
            offset = .21-.57*t**3
            for i in range(18):
                b = tau*i/18
                verts.extend((x+cos(a)*offset+r*size*cos(b),y+sin(a)*offset+r*size*sin(b),
                              z+.06-length*(1-t)))
        bead.data.vertices.foreach_set('co',verts)
        bead.data.update()


# Radial section, from the footprint over the two curled shelves into the socket.
# radius, height fraction, fluting, crease depth, drip weight
PROFILE = [
    (0,0,0,1,0),(8.4,0,.89,.5,0),(9.19,.002,1,.24,0),(9.61,.073,1,0,0),
    (9.53,.142,.96,0,0),(8.84,.173,.86,.07,0),(8.08,.144,.77,.8,0),
    (7.8,.22,.6,.52,0),(8.45,.205,.56,.24,0),(8.65,.259,.59,0,0),
    (8.45,.393,.57,0,0),(7.93,.445,.54,0,0),(7.17,.456,.48,.26,0),
    (6.92,.405,.36,.86,0),(6.38,.50,.27,.64,0),(6.24,.61,.29,.64,0),
    (6.88,.62,.35,.41,.26),(7.23,.56,.42,.16,.90),(7.82,.57,.42,.06,1),
    (7.89,.636,.43,0,.89),(7.54,.718,.41,0,.43),(6.67,.739,.32,.31,.06),
    (6.2,.715,.24,.64,0),(6.02,.77,.21,.4,0),(6.47,.815,.21,.05,0),
    (6.31,.938,.15,0,0),(5.82,1.005,.08,.11,0),(5.3,1,0,.58,0),
    (4.7,.93,0,.73,0),(0,.94,0,1,0)]
N = 320


def blink(amount):
    # Draw the two halves of the lip together along a shallow arc over the cornea.
    lids.hide_render = amount == 0
    if not amount:
        return
    coords = []
    for j in range(43):
        for i in range(160):
            a = tau*i/160
            u,v = cos(a), sin(a)
            q = amount*min(1,j/41)
            k = (1-(.84*v)**2)**.5
            x = (1-q)*.94*u+q*.88*k
            y = (1-q)*.94*v+q*.84*v
            z = (1-q)*(-.34-.36*max(0,-u)**2)+q*.475*k+.50*max(0,-u)**2*sin(pi*q)
            r = 5.39+.067*cos(18*q+.5*v)+.02*sin(21*a)
            r += (0,.065,.11,.03,-.025)[max(0,j-38)]
            norm = r/(x*x+y*y+z*z)**.5
            coords.extend((x*norm,y*norm,z*norm))
    lids.data.vertices.foreach_set("co",coords)
    lids.data.update()


def mantle(x, z, tilt, sx, sy, wave, offset, lean, diving):
    from math import exp, tanh
    coords = []
    for r,h,w,crease,d in PROFILE:
        for i in range(N):
            a = i*tau/N
            u,v = cos(a),sin(a)
            b = a+.06*sin(a*3)+.019*sin(a*8)+.04*sin(wave)
            flute = .72*sin(7*a+h*6)+.48*cos(12*a-6*h)+.24*sin(22*a-2*h)
            toes = (.79*tanh(1.65*cos(18*b)+.74*sin(31*a))+.30*sin(9*a)) * max(0,1-h*4)
            drop = exp(-2.7*(1-cos(18*b)))*(.67+.32*sin(11*a))
            radius = r+w*(flute+toes)+.57*d*drop
            dip = max(0,-u)**2
            radius -= .68*dip*h*h
            reach = radius*u*(sx+(cos(tilt)-sx)*h)
            width = radius*v*(sy+(1-sy)*h)
            crest = max(1.24,z-(2.12+1.24*dip)*cos(tilt)-min(r,5.5)*u*sin(tilt))
            ripple = .83*cos(6*a-3*h+wave)+.31*sin(11*a+h)+.18*cos(18*a+4*h)
            height = h*crest*(1+.20*ripple*sin(pi*h)-.142*d*drop)
            cx = offset*(1-h)+(x-(2.12+1.24*dip)*sin(tilt))*h
            if diving:
                # On impact the outside of the foot streams backwards in a low wake.
                trail = (1-h)*(1-u)*.5
                width = width*(1-.19*trail)-.94*trail
                height *= 1-.39*(1-u)*sin(pi*h)*.5
                height += .52*trail**3
            coords.extend((cx+reach,width+h*lean,height))
    drips(coords)
    foot.data.vertices.foreach_set("co",coords)
    foot.data.update()


# Eye centre, socket pitch, gaze elevation, footprint lengths, base shift, compression
WALK = [
    (2.65,6.3,14,17,1.23,1.05,-.77,.82),
    (1.05,7.2,17,15, .98,.93, .03,.99),
    ( .05,8.2,18,16, .89,.89, .22,1.01),
    (2.40,6.2,13,17,1.22,1.05,-.79,.81),
    (1.18,7.1,16,14,1.03,.94,-.10,.98),
    ( .21,8.1,18,17, .91,.89, .15,1.02)]
ATTACK = [
    ( .55,5.99,11, 7,1.15,1.07,-.34,.72),
    (2.33,10.48,29,36,.89,.88,-1.36,1.05),
    (7.38,6.25,36,16,1.12,.88,-.87,.76),
    (8.29,6.37,39,17,1.11,.88,-.67,.77),
    (1.14,7.26,18,15,1.01,.99, .06,.98)]


def pose(name, phase):
    # Foreshorten the dive less than the stand. Keep the long trail visible
    # from both ends by banking the body and turning across the line of sight.
    if root.animation_data is None:
        root["dive"] = 0.
        bank = "-0.235*sin(turn)**3"
        swing = "(0.68*cos(turn)+0.165)*max(0,-sin(turn))-0.62*max(0,sin(turn))"
        for axis, expression in ((1, bank), (2, swing)):
            driver = root.driver_add("rotation_euler",axis).driver
            turn = driver.variables.new()
            turn.name = "turn"
            turn.type = "TRANSFORMS"
            turn.targets[0].id = root.parent
            turn.targets[0].transform_type = "ROT_Z"
            dive = driver.variables.new()
            dive.name = "dive"
            dive.type = "SINGLE_PROP"
            dive.targets[0].id = root
            dive.targets[0].data_path = '["dive"]'
            driver.expression = f"dive*({expression})"
    t = tau*phase
    lean = yaw = shut = 0
    if name == "idle":
        i = round(phase*8)
        yaw = (0,13,19,6,-9,-18,-12,-3)[i]
        shut = (0,0,0,.21,1,.16,0,0)[i]
        lean = .43*sin(t)
        params = (.94+.33*sin(t),7.54+.46*sin(t)-.47*shut,16+3*sin(t),
                  (17,20,22,16,15,10,11,16)[i],1-.031*sin(t),1-.04*sin(t),0,1)
        wave = .6*sin(t)
    elif name == "walk":
        params = WALK[round(phase*6)]
        lean = .36*cos(t)
        wave = t
    else:
        params = ATTACK[round(phase*5)]
        wave = t
    x,z,pitch,elevation,sx,sy,offset,squash = params
    tilt = radians(pitch)
    diving = name == "attack" and round(phase*5) in (2, 3)
    root["dive"] = float(diving)
    root.location.z = 2.02 if diving else 0
    root.scale = (1.06 if diving else 1,1,squash)
    cup.location = (x,lean,z)
    cup.rotation_euler.y = tilt
    gaze.rotation_euler = (0,-tilt-radians(elevation),radians(yaw))
    mantle(x,z,tilt,sx,sy,wave,offset,lean,diving)
    blink(shut)
