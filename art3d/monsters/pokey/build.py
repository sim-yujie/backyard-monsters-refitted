"""Pokey. A continuous latitude surface split at the smile."""
from math import pi
import bpy
import numpy as np
from numpy import cos, sin, sqrt, exp
from paint import paint

parts = {}
colors = {}


def pigment(name, base, accent, rough=.55, glow=0, wear=.045):
    mat = paint(name, base, accent, scale=5, roughness=rough, wear=wear)
    shader = mat.node_tree.nodes["Principled BSDF"]
    if glow:
        shader.inputs["Emission Color"].default_value = (*base, 1)
        shader.inputs["Emission Strength"].default_value = glow
    colors[name] = mat


def palette():
    pigment("berry", (1, .005, .065), (1, .034, .131), .45, .142, .012)
    pigment("brow", (.852, .01, .147), (1, .07, .26), .39, .027)
    pigment("lip", (1, .045, .166), (1, .153, .29), .43)
    pigment("thorn", (.087, .003, .142), (.189, .014, .259), .54, 0, .003)
    pigment("socket", (.02, .001, .024), (.059, .004, .04), .57, 0, .001)
    pigment("eye", (.001, .354, 1), (.008, .569, 1), .39, .758, .01)
    pigment("ruby", (.87, .006, .029), (1, .055, .009), .31, .17)
    pigment("pupil", (.012, .001, .015), (.042, .002, .015), .48, 0, .002)
    pigment("glint", (1, 1, 1), (1, 1, 1), .35, 1.3)
    pigment("throat", (.044, .001, .011), (.197, .002, .02), .56, 0, .002)
    pigment("ivory", (1, .735, .455), (1, .979, .852), .41, .146)
    pigment("enamel", (.94, .628, .39), (1, .897, .737), .46, .097)

    colors["throat"].node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = 0
    paint_relief("berry")
    paint_relief("thorn")


def paint_relief(name):
    """Light in world space so the turn keeps one upper-left highlight."""
    tree = colors[name].node_tree
    shader = tree.nodes["Principled BSDF"]
    base = shader.inputs["Base Color"]
    albedo = base.links[0].from_socket

    def node(kind, inputs, output=0, **props):
        n = tree.nodes.new("ShaderNode"+kind)
        for key, value in props.items():
            setattr(n, key, value)
        for key, value in inputs.items():
            if isinstance(value, bpy.types.NodeSocket):
                tree.links.new(value, n.inputs[key])
            else:
                n.inputs[key].default_value = value
        return n.outputs[output]

    def tint(value, target, amount, mode="MIX"):
        return node("MixRGB", {0: amount, 1: value, 2: target}, blend_type=mode)

    def ramp(value, lo, hi):
        return node("MapRange", {"Value": value, "From Min": lo, "From Max": hi})

    normal = node("NewGeometry", {}, "Normal")
    shade = node("Attribute", {}, "Fac", attribute_name="shade")
    if name == "berry":
        alignment = node("VectorMath", {0: normal, 1: (-.61, -.27, .745)},
                         "Value", operation="DOT_PRODUCT")
        wash = tint((.32, .045, .078, 1), (1.65, 1.41, 1.28, 1), ramp(alignment, -.5, .58))
        albedo = tint(albedo, wash, 1, "MULTIPLY")
        albedo = tint(albedo, (1, .116, .242, 1), ramp(alignment, .69, 1))
        albedo = tint(albedo, (.052, .014, .071, 1), shade, "MULTIPLY")
        shader.inputs["Emission Color"].default_value = (1, .002, .011, 1)
        shader.inputs["Specular IOR Level"].default_value = .121
    else:
        shader.inputs["Specular IOR Level"].default_value = .04
        # Long narrow streak on the lit slope, fading before the root.
        axis = node("Attribute", {}, "Vector", attribute_name="axis")
        axis = node("VectorTransform", {0: axis}, vector_type="VECTOR",
                    convert_from="OBJECT", convert_to="WORLD")

        def across(vector):
            along = node("VectorMath", {0: vector, 1: axis}, operation="PROJECT")
            radial = node("VectorMath", {0: vector, 1: along}, operation="SUBTRACT")
            return node("VectorMath", {0: radial}, operation="NORMALIZE")

        light = (-.411, -.742, .521)
        lit = node("VectorMath", {0: normal, 1: light}, "Value", operation="DOT_PRODUCT")
        albedo = tint(albedo, (.264, .028, .354, 1), ramp(lit, .4, 1))
        streak = node("VectorMath", {0: across(normal), 1: across(light)},
                      "Value", operation="DOT_PRODUCT")
        band = node("Math", {0: ramp(streak, .66, 1), 1: 6.8}, operation="POWER")
        band = node("Math", {0: band, 1: ramp(lit, .12, .78)}, operation="MULTIPLY")
        gleam = node("Math", {0: band, 1: ramp(shade, .166, .41)}, operation="MULTIPLY")
        albedo = tint(albedo, (.59, .269, .814, 1), gleam)
        shader.inputs["Emission Color"].default_value = (.195, .099, .278, 1)
        tree.links.new(gleam, shader.inputs["Emission Strength"])
        albedo = tint(albedo, (.742, .42, .95, 1), ramp(shade, .921, .997))
    tree.links.new(albedo, base)


def xyz(x, y, z):
    return np.stack(np.broadcast_arrays(x, y, z), axis=-1)


def radial(u, v):
    return xyz(cos(u)*cos(v), sin(u)*cos(v), sin(v))


def patch(name, color, points, flip=False, split=None):
    """Make a grid once, updating only its vertices for successive poses."""
    rows, cols, _ = points.shape
    coords = points.reshape(-1, 3)
    if name in parts:
        mesh = parts[name]
        mesh.vertices.foreach_set("co", np.ascontiguousarray(coords, dtype='f').ravel())
        mesh.update()
        return
    mesh = bpy.data.meshes.new(name)
    faces = []
    wrap = color == "thorn"
    for j in range(rows-1):
        for i in range(cols if wrap else cols-1):
            k = j*cols+i
            right = j*cols+(i+1)%cols
            face = (k, right, right+cols, k+cols)
            if split:
                seam, corner = split
                if j == seam:
                    continue
                if j == seam+1:
                    face = tuple(v-cols if v//cols == j and
                                 (v%cols <= corner or v%cols >= cols-1-corner)
                                 else v for v in face)
            faces.append(face[::-1] if flip else face)
    mesh.from_pydata(coords.tolist(), [], faces)
    mesh.materials.append(colors[color])
    if color == "thorn":
        tip = mesh.attributes.new("shade", 'FLOAT', 'POINT')
        values = np.linspace(0, 1, rows)
        tip.data.foreach_set("value", values.repeat(cols).astype("f"))
    mesh.polygons.foreach_set("use_smooth", np.ones(len(faces), dtype=bool))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = ball
    parts[name] = mesh


def grid(n, m):
    return np.linspace(0, 1, n+1)[None, :], np.linspace(0, 1, m+1)[:, None]


def smile(u):
    return -.373+.236*sin(np.minimum(abs(u)*1.48, pi/2))**2


def gap(u):
    return sqrt(np.maximum(0, 1-(u/corner)**4))


def jaw(u, v, side):
    # Taper the jaw movement out to the corners and the poles.
    f = np.maximum(0, 1-(u/corner)**4)
    spread = opening*np.where(f < .31, f*f*(.62-f)/.31**2, f)
    weight = spread*np.maximum(0, cos(v))**1.6
    return xyz((.254 if side>0 else .182)*weight, 0, weight*(.569 if side>0 else -.697))


def face(u, v, d=0, side=1):
    # Soft muzzle, paired nostril dimples and transverse forehead furrows.
    nose = exp(-(u/.27)**2-((v+.066)/.155)**2)
    pits = exp(-((abs(u)-.066)/.044)**2-((v+.074)/.063)**2)
    arc = v-.552+.126*cos(u*4.92)
    folds = (.119*exp(-(arc/.078)**2)-.034*exp(-((arc-.093)/.044)**2)
             +.092*exp(-((arc-.185)/.086)**2))*exp(-(u/.775)**4)
    folds += .087*exp(-((abs(u)-.046)/.037)**2-((v-.227)/.132)**2)
    base = radial(u, v)*(1+.101*nose-.052*pits+folds+d)[..., None]
    return base+jaw(u, v, side) if side else base


def shell():
    a, t = grid(176, 96)
    mouth = -corner*cos(pi*a)
    u = np.concatenate([np.linspace(-pi, -corner, 65)[None, :-1], mouth,
                        np.linspace(corner, pi, 65)[None, 1:]], axis=1)
    sides, latitudes = [], []
    for sign in [-1, 1]:
        edge = smile(u)+sign*.101*gap(u)
        v = edge + (sign*pi/2-edge)*t
        latitudes.append(v)
        sides.append(face(u, v, side=sign))
    # Share the complete equator outside the mouth.
    skin = np.concatenate([sides[0][::-1], sides[1]])
    patch('hide', 'berry', skin, split=(sides[0].shape[0]-1, 64))
    # Soft pigment pooling in the lip crease, folds and spike sockets.
    skin_v = np.concatenate([latitudes[0][::-1], latitudes[1]])
    unit = radial(u, skin_v)
    shade = .79*exp(-((skin_v-smile(u)+.151)/.082)**2)*exp(-(u/corner)**8)
    groove = skin_v-.552+.126*cos(u*4.92)
    shade += .879*exp(-((groove-.093)/.048)**2-(u/.742)**4)
    for azimuth, latitude, size in quills():
        chord = np.sum(unit*radial(azimuth, latitude), axis=2)
        shade = np.maximum(shade, .976*exp(-(np.maximum(0, 2-2*chord)/(.25*size)**2)**4))
    mesh = parts['hide']
    field = mesh.attributes.get('shade') or mesh.attributes.new('shade', 'FLOAT', 'POINT')
    field.data.foreach_set("value", shade.astype('f').ravel())
    t = np.linspace(0, 1, 37)[:, None]
    u = mouth
    bottom = face(u, smile(u)-.101*gap(u), side=-1)
    top = face(u, smile(u)+.101*gap(u))
    wall = bottom*(1-t[..., None])+top*t[..., None]
    wall[..., 0] -= (.21+.487*opening)*sin(t*pi)**.75*gap(u)
    wall[..., 1] *= 1-.594*opening*sin(t*pi)*gap(u)
    patch('inside', 'throat', wall)

    # A two-lobed tongue coming up from the floor of the mouth.
    a, t = grid(56, 28)
    y = sin(pi*t)*cos(2*pi*a)
    x = sin(pi*t)*sin(2*pi*a)
    tongue = xyz(.523+.388*x-.265*(1-opening), .474*y,
                 -.839+.346*(1-opening)+.187*cos(pi*t)-.039*exp(-(y/.14)**2))
    patch('tongue', 'lip', tongue)

    # Roll the lip outward around both corners of the grin.
    a, t = grid(176, 20)
    u = corner*cos(2*pi*a)
    v = smile(u)+.101*sin(2*pi*a)*sqrt(1+cos(2*pi*a)**2)
    r = .047+.006*sin(2*pi*a)
    pu = u+r*cos(a*2*pi)*cos(t*2*pi)
    pv = v+r*sin(a*2*pi)*cos(t*2*pi)
    shift = np.where((a<.5)[..., None], jaw(u, v, 1), jaw(u, v, -1))
    patch("smirk", "lip", face(pu, pv, .019+r*sin(t*2*pi), 0)+shift, True)


def eyes():
    a, r = grid(72, 24)
    x, z = r*cos(a*2*pi), r*sin(a*2*pi)
    for side in [-1, 1]:
        for name, dx, dy, rx, ry, lift in [
            ('socket', 0, 0, 1.145, 1.182, .009),
            ('eye', 0, 0, 1, 1, .031),
            ('ruby', -.216, .016, .372, .571, .038),
            ('pupil', -.222, .024, .226, .351, .044),
            ('glint', -.222-side*.099, .013, .081, .119, .052)
        ]:
            h, k = dx+rx*x, dy+ry*z
            u = side*(.506+.415*h)
            v = .195+.279*k*(1-blink)+.11*h-.094*blink+.033*h*opening
            depth = lift+.078*(1-h*h-k*k)
            if name == 'socket':
                depth = .024+.052*(1-h*h-k*k)
            if name != "socket":
                depth -= .165*blink**4
            depth -= .028*r**32
            patch(name+str(side), name, face(u, v, depth), side>0)

        # The inner ends of the brows bunch together over the bridge.
        a1, t = grid(72, 28)
        b = a1*2-1
        u = side*(.526+.51*b)
        v = .295+.168*b+.151*(1-b*b)-.161*blink+.052*taunt*side+(.059+.042*b)*opening
        radius = .149*sin(pi*a1**.72)**.38
        # Undercut just beneath the ridge.
        roll = sin(pi*a1**.6)**.48
        patch('lid'+str(side), 'socket',
              face(u, v-.042*roll+radius*cos(t*2*pi), .074*roll+radius*sin(t*2*pi)), side<0)
        patch('brow'+str(side), 'brow',
              face(u, v+radius*cos(t*2*pi), .107*roll+radius*sin(t*2*pi)), side<0)
        u = side*(.066+.026*x-.012*z)
        patch('slit'+str(side), 'throat', face(u, -.078+.047*z, .014-.026*r**22), side>0)


def spike(name, u, v, size):
    a, t = grid(32, 32)
    n = radial(u, v)
    tangent = xyz(-sin(u), cos(u), 0)
    ring = (tangent*cos(2*pi*a)[..., None]
            +radial(u, v+pi/2)*sin(2*pi*a)[..., None])
    # Rounded root rolls into a concave taper; the point curls back.
    width = .261*size*(1-t)**1.07*(1-.27*exp(-(t/.115)**2))
    width = width*(1+.04*cos(10*pi*a+t*3))
    sweep = (n*cos(u)*cos(v)-xyz(1, 0, 0))
    profile = n*(.901+(.099+.419*size)*t[..., None])
    bend = sweep*(.053*size*t**2)[..., None]
    # Lay the spines back along the direction of travel.
    crown = max(0, sin(v))**2
    wind = (t**1.45*opening*size)[..., None]*xyz(-.369, .148*n[1]*crown, (.31+.216*max(n[0], 0))*crown)
    # Conform the collar to the same moving surface as the skin.
    shape = profile+bend+ring*width[..., None]+wind
    root = n+ring*width[..., None]
    az = np.arctan2(root[..., 1], root[..., 0])
    lat = np.arctan2(root[..., 2], np.hypot(root[..., 0], root[..., 1]))
    local = jaw(az, lat, 1 if v>0 else -1)
    center = jaw(u, v, 1 if v>0 else -1)
    shape += local+(center-local)*t[..., None]
    patch(name, "thorn", shape[:, :-1])
    mesh = parts[name]
    field = mesh.attributes.get("axis") or mesh.attributes.new("axis", 'FLOAT_VECTOR', 'POINT')
    axis = shape[-1, 0]-shape[0, :-1].mean(axis=0)
    field.data.foreach_set("vector", np.tile(axis, len(mesh.vertices)).astype('f'))


def quills():
    # Golden-angle spiral with a gap for the jaws and a taller crown.
    for i in range(33):
        u = (i*2.4+1.14)%(2*pi)-pi
        v = np.arcsin(1-2*(i+.5)/33)
        if abs(u)<1.55 and -1<v<.91:
            continue
        # Leave pink gaps between the larger rear and flank cones.
        if i in (2, 13, 23, 31):
            continue
        if i == 1:
            yield 0, 1.015, 1.073
        else:
            yield u, v, .911+.24*cos(i*1.73)
    for side in [-1, 1]:
        yield side*1.132, .87, .968
        yield side*1.416, -.707, .751


def spikes():
    for i, quill in enumerate(quills()):
        spike('spike'+str(i), *quill)


def teeth():
    a, t = grid(32, 28)
    for i, (u, w, h) in enumerate([(.164, .079, .248), (.409, .087, .275), (.694, .157, .593), (.967, .077, .255)]):
        for sign in [-1, 1]:
            r = w*(1-t)**1.09*sqrt(1-(1-t)**10)*1.4
            angle = sign*(u+w*.19*sin(pi*t)+.062*t*t)+r*cos(2*pi*a)
            v = smile(u)+.086*gap(u)-t*h*(1-.04*opening)
            d = -.06+.194*sin(t*pi*.71)+r*sin(2*pi*a)
            mount = jaw(angle, smile(angle)+.1*gap(angle), 1)
            patch('fang'+str((i, sign)), 'ivory' if i == 2 else 'enamel', face(angle, v, d, 0)+mount, True)

    for i, u in enumerate([-.532, -.266, 0, .266, .532]):
        size = .331+.031*abs(u)
        r = .139*(1-t)**1.156*sqrt(1-(1-t)**9)
        angle = u+r*cos(2*pi*a)
        v = smile(u)-.093*gap(u)+t*size-.119*(1-t)**6
        d = -.081+.123*sin(t*pi*.7)+r*sin(2*pi*a)-.283*(1-opening)**2
        mount = jaw(angle, smile(angle)-.1*gap(angle), -1)
        patch('lower'+str(i), 'ivory', face(angle, v, d, 0)+mount)


def pose(row_name, phase):
    """Pose the local face surfaces before scaling and tipping the whole ball."""
    global opening, blink, taunt, corner
    opening = blink = taunt = 0
    bank = yaw = 0
    shift = .093
    if row_name == "walk":
        sx, sy, sz, height, pitch = [
            (1.24, 1.20, .686, .933, .226),
            (.817, .847, 1.162, 1.797, .325),
            (.982, .969, 1.018, 1.345, .275),
        ][round(phase*6)%3]
        bank = .052*sin(phase*2*pi)
    elif row_name == "attack":
        sx, sy, sz, height, pitch, shift, opening = [
            (1.18, 1.12, .673, .903, .212, -.14, 0),
            (1.16, 1.105, 1.113, 1.493, .189, -.186, .105),
            (1.107, 1.127, .949, 1.272, .048, .422, 1),
            (1.151, 1.138, .819, 1.131, .038, .48, .841),
            (.978, .976, 1.055, 1.397, .292, .084, .043),
        ][round(phase*5)]
    else:
        breath = sin(phase*2*pi)
        index = round(phase*8)%8
        blink = [0, 0, 0, 0, .145, .946, .027, 0][index]
        taunt = [0, .32, .93, .72, .185, 0, 0, 0][index]
        sx = sy = 1-.037*breath
        sz = 1+.063*breath
        height = 1.31*sz
        pitch = .29+.054*breath
        yaw = .089*breath
        bank = .101*taunt
        shift += .048*breath
    corner = 1.08+.416*opening
    root.location = (shift, 0, height)
    root.scale = (sx, sy, sz)
    ball.rotation_euler = (bank, -pitch, yaw)
    shell()
    eyes()
    spikes()
    teeth()


def build():
    global root, ball
    root = bpy.data.objects.new("Hop", None)
    ball = bpy.data.objects.new("Pokey", None)
    for obj in [root, ball]:
        bpy.context.scene.collection.objects.link(obj)
    ball.parent = root
    palette()
    pose("idle", 0)
    return root
