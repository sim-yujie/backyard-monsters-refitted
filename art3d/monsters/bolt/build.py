"""Bolt. Dimensions in native pixels, facing along X."""
from math import cos, sin, pi, tau, radians
import bpy
from mathutils import Vector as V, Matrix
import paint

X, Y, Z = (V(v) for v in [(1,0,0),(0,1,0),(0,0,1)])
palette = {}


def build():
    global root, body, throat, face, tongue, shell, spurs, bar
    root = bpy.data.objects.new("Bolt", None)
    bpy.context.scene.collection.objects.link(root)
    for key, tones in {
        "pink":"4a0c10 d8512f f09a72", "lip":"52151b a8583c f1c494",
        "claw":"39040c 8b0c14 c72f28",
        "blue":"090c17 111521 333745", "red":"580e1b c4201e ff6747",
        "pearl":"78504c cca385 f9deba", "plum":"432976 6747bc 8c6ae2",
        "root":"451720 913732 d58368", "ivory":"b57a61 f6dbb3 fff8e9",
        "spark":"426eba 88dafa e6ffff",
        "drum":"380c16 7a2215 c85c34", "dark":"100511 260510 470e1c",
    }.items():
        shade, mid, light = [[(n/255)**2.2 for n in bytes.fromhex(rgb)] for rgb in tones.split()]
        palette[key] = paint.skin(key, light, mid, shade, mottling=.105, crease=.88,
                                  crease_color=(.078,.003,.009) if key=="pink" else None)
    glazes()
    shell = part("Carapace", root)
    spurs = [part("Pearl spurs", shell) for _ in range(3)]
    body = part("Chest", root)
    throat = part("Neck", root)
    face = part("Hammerhead", root)
    bar = part("Eye drum", face)
    tongue = part("Tongue", face)
    bpy.app.handlers.render_pre.append(look)
    return root


def look(scene):
    heading = -root.parent.rotation_euler.z
    front = max(0,sin(heading))
    back = max(0,-sin(heading))
    reach = motion.hx > 8
    # Show more flank in the front quarters and throw the strike across
    # the frame when looking into the mouth.
    yaw = 23*cos(heading)*front
    if reach:
        yaw += 23*front**2*cos(3.35*(heading-1.26))
    root.rotation_euler.z = radians(yaw)
    theta = heading - root.rotation_euler.z
    face.rotation_euler.z = radians(motion.swivel - (13 if reach else 22)*cos(theta)*(1-.63*front))
    # Roll the eye bar independently of the jaw as the tail comes into view.
    reveal = min(1,max(0,(.148-sin(heading))/.23))
    reveal = reveal*reveal*(3-2*reveal)
    turn = 65-35*back
    if reach:
        turn += 16*max(0,-cos(theta))*sin(pi*back)
    bar.rotation_euler.z = reveal*(radians(turn)*cos(theta)-face.rotation_euler.z)
    bar.rotation_euler.x = radians(24 if reach else 9)*cos(theta)*reveal
    bar.location.z = .26 + (.036*reveal*cos(theta)**2 if reach else 0)
    # Compress the exposed neck above the chest at the two side views.
    side = cos(theta)**6 * (1-reveal) if not motion.attacking else 0
    tuck = (.28+.11*cos(theta))*side
    if not reach:
        tuck += (.29 if motion.hz > 16 else .14)*back**3
    throat.scale.z = 1-tuck
    throat.location.z = .61*tuck
    face.location.z = .1*motion.hz - (.1*motion.hz-.61)*tuck

    # Turn the carapace down around the middle plates to show the long
    # dorsal taper. Slide the leading plate forward to meet the chest.
    rear = max(0, (.12-sin(heading))/1.12)
    stack = rear*(2-rear)
    pitch = radians(23 if not reach else 12)*stack
    if reach:
        pitch -= radians(23)*front**12
    shell.rotation_euler.y = -pitch
    # Keep the spurs upright in their sockets as the plates tilt toward us.
    for pair in spurs:
        pair.rotation_euler.y = radians(30)*back**2
    shell.scale.x = 1+.15*stack
    shell.location = (.24*stack, 0, (.28+.07*motion.stretch)*stack)
    root.scale = (1, 1+.21*front+.035*back,
                  1.02-.146*cos(theta)**4 + .068*back)
    # Swing the soft tip away from the sight line while leaving its root
    # between the lower tusks. Shorten the projection on the leftward hit.
    tongue.rotation_euler.z = radians((14 if reach else 21)*cos(theta))
    if reach:
        tongue.rotation_euler.z += radians(35)*min(0,cos(theta))
    tongue.scale.x = (1-.18*max(0,-cos(theta)) if reach else 1)*motion.extension
    # Raise the viewing angle from behind, pivoting near the hind feet.
    angle = radians(26 if reach else 16)*back**3

    depth = .22*front**2 if not reach else 0
    # Leave room for the tail and fork after downsampling.
    rise = (1.165+.18*max(0,motion.stretch))*sin(angle)+.049*back+.06*stack
    if not reach:
        rise += .068*back**6
    else:
        # Show the back above the jaw on the head-on strike.
        angle -= radians(13)*front**12
        rise += (.18+.09*max(0, 8-motion.hz))*front**12 - .18*stack
    root.rotation_euler.y = -angle
    # Keep the extended fork inside the left edge of the asymmetric cell.
    shift = .102*max(0,-cos(theta))**5 if reach else 0
    root.location = (depth*sin(heading)+shift*cos(heading),
                     -depth*cos(heading)+shift*sin(heading),rise)


def spline(points, steps):
    pts = [V(p) for p in points]
    pad = [pts[0]]+pts+[pts[-1]]
    for a,b,c,d in zip(pad,pad[1:],pad[2:],pad[3:]):
        for i in range(steps):
            t = i/steps
            yield b + .5*t*((c-a)+t*((2*a-5*b+4*c-d)+t*(3*(b-c)+d-a)))
    yield pts[-1]


def tint(crease=0, highlight=0):
    washes[len(verts)] = (crease,highlight)


def loft(mat, rings, count=24):
    start = len(verts)
    for i,ring in enumerate(rings):
        for j in range(count):
            p = ring(tau*j/count)
            verts.append(tuple(.1*(offset + basis @ p)))
            if i:
                u = start + count*i + j
                v = start + count*i + (j+1)%count
                faces.append((u-count,v-count,v,u))
                mats.append(mat(i) if callable(mat) else mat)
    faces.extend([tuple(range(start+count-1,start-1,-1)),tuple(range(len(verts)-count,len(verts)))])
    mats.extend([mat(0),mat(i)] if callable(mat) else [mat,mat])


def band(mat, origin, axis, profile, ratio=1, steps=3):
    axis = axis.normalized()
    a = (Z if abs(axis.z)<.9 else X).cross(axis).normalized()
    b = axis.cross(a)
    def ring(x,r):
        return lambda t: V(origin)+x*axis+r*(cos(t)*a+ratio*sin(t)*b)
    loft(mat,(ring(x,r) for x,r in spline(profile,steps)))


def bulb(mat,p,x,y,z):
    band(mat,p,X,[(x*sin(a*pi/16),y*cos(a*pi/16)) for a in range(-8,9)],z/y,1)


def tendril(mat, points, count=12, tip=False):
    samples = list(spline(points,4))
    rings = []
    a = None
    for i,p in enumerate(samples):
        d = (samples[min(i+1,len(samples)-1)]-samples[max(0,i-1)]).xyz.normalized()
        if a is None:
            a = (Y if abs(d.y)<.9 else Z).cross(d)
        b = d.cross(a).normalized()
        a = b.cross(d)
        def ring(t,p=p,a=a,b=b):
            if tip:
                tint(highlight=max(0,1-p.w/.32))
            return p.xyz+p.w*(cos(t)*a+sin(t)*b)
        rings.append(ring)
    loft(mat,rings,count)


def glazes():
    for key in ("blue", "plum", "spark", "pink", "claw"):
        tree = palette[key].node_tree
        node, mix = paint._brushes(tree)
        shader = tree.nodes["Principled BSDF"]
        socket = shader.inputs["Emission Color"]
        wash = socket.links[0].from_socket
        facing = node("LayerWeight", {"Blend": .5}, "Facing")
        normal = node("NewGeometry", {}, "Normal")
        def sheen(direction, power):
            dot = node("VectorMath",{0:normal,1:direction},"Value",operation="DOT_PRODUCT")
            return node("Math",{0:node("Math",{0:dot,1:0},operation="MAXIMUM"),1:power},operation="POWER")
        stroke = node("Attribute", {}, "Fac", attribute_name="highlight")
        if key == "pink":
            wash = mix(wash,(1,.38,.30,1),stroke)
        elif key == "claw":
            wash = mix(wash,(1,.38,.27,1),stroke)
        elif key == "blue":
            # Cool grazing light on the raised shoulders of the carapace.
            rim = node("Math",{0:facing,1:1.6},operation="POWER")
            wash = mix(wash,(.012,.015,.02,1),rim,"ADD")
            wash = mix(wash,(.35,.42,.51,1),sheen((-.38,-.73,.57),85),"ADD")
            wash = mix(wash,(.33,.37,.417,1),stroke,"ADD")
            shader.inputs["Roughness"].default_value = .62
            shader.inputs["Specular IOR Level"].default_value = .14
        elif key == "plum":
            # Violet core inside the darker edge of the glass.
            wash = mix((.28,.069,1.29,1),(.036,.002,.138,1),
                       node("MapRange",{"Value":facing,"From Max":.32}))
            wash = mix(wash,(.076,.042,.21,1),facing,"ADD")
            wash = mix(wash,(2.1,1.9,3,1),sheen((-.32,-.814,.485),96),"ADD")
            wash = mix(wash,(.24,.14,.38,1),sheen((.4,-.74,-.54),25),"ADD")
            shader.inputs["Roughness"].default_value = .22
            shader.inputs["Specular IOR Level"].default_value = .057
            shader.inputs["Emission Strength"].default_value = 1.1
        else:
            shader.inputs["Emission Strength"].default_value = 2.2
        tree.links.new(wash,socket)


def abdomen():
    sockets = []
    for i,(x,r) in enumerate([(0,4.45),(-3.3,4.92),(-6.6,4.3),(-9.1,2.85)]):
        x -= .3*i*motion.stretch
        r += .095*motion.breath
        z = .77*r+.58 + motion.hump*(.41,1,.66,.16)[i]
        # A curled trailing edge overhangs a recessed seam on the next plate.
        def plate(u,w,edge,shadow):
            def ring(t):
                ripple = 1+.015*cos(6*t+u)+.006*sin(13*t)
                scallop = .33*cos(2*t) + .09*sin(5*t)
                top = max(0,sin(t))
                streak = max(0,1-abs(u-.37+.29*cos(3*t))/.64)**2
                tint(shadow,edge*top**1.5*.76 + streak*top**2.55*1.18)
                return V((x+u+scallop, r*w*cos(t)*ripple, z+.79*r*w*sin(t)*ripple))
            return ring
        profile = [(-1.97,.28,0,.8),(-1.95,.75,0,.77),(-1.76,.94,0,.39),
                   (-1.53,1,.24,0),(-1.23,1.026,.73,0),(-.85,1,.08,0),
                   (-.34,.99,0,0),(.68,.94,0,0),(1.14,.86,0,.38),
                   (1.51,.78,0,.85),(2.29,.52,0,.91),(2.46,.13,0,.9)]
        loft("blue",(plate(*p) for p in spline(profile,4)),48)
        if i<3:
            h = z+.574*r
            sockets.append((x,.65*r,h))
            for s in (-1,1):
                axis = V((-.16,s*.48,1)).normalized()
                band("root",(x-.07,s*.65*r,h),axis,[(-.85,.63),(-.25,1.02),(.04,.99),(.24,.81),(.05,.58)])
    # Two diminishing annuli turn up slightly at the pointed tip.
    def tail(u,r,edge):
        def ring(t):
            tint(0,max(0,sin(t))*edge)
            return V((x+u,r*cos(t),z+.77*r*sin(t)+.34*(-u-1)))
        return ring
    loft("blue",(tail(*p) for p in spline([(-3.73,.02,0),(-3.31,.67,.29),
        (-2.79,1.07,0),(-2.63,1.02,0),(-2.39,1.56,.39),(-2.09,1.76,.08),
        (-1.46,1.98,0),(-1.07,1.38,0)],4)),36)
    for s in (-1,1):
        for i,r in enumerate([4,4.4,4.4,4,3.6,2.65]):
            x = .9-1.9*i-.165*i*motion.stretch
            high = motion.hump*(.36,.61,.95,.85,.53,.19)[i]
            stride = motion.t-.92*i+.68*s
            step = .69*sin(stride) if motion.stride else 0
            up = .83*max(0,cos(stride)) if motion.stride else 0
            band("root",(x,s*(r-.36),2.39+high),s*Y-.5*Z,[(-.93,.67),(-.36,.91),(.19,.84),(.35,.56)])
            tendril("claw",[(x,s*(r-1.8),2.4+high,.66),(x+.17,s*r,1.99+high,.6),
                           (x+.32+.53*step,s*(r+1.52),1.63+.59*high+.6*up,.38),(x-.34+step,s*(r+2.28),up,.02)],tip=True)
    return sockets


def chest():
    # The outer roll folds back into a fluted sucker with a pale floor.
    def roll(u,r,amount):
        def ring(t):
            ripple = amount*(.19*sin(14*t+.6*u)+.06*cos(7*t))
            if u < 4.03:
                phase = 8.68*u + 2.3*sin(t+.25*u) + .62*sin(3*t+u) + .41*sin(6*t-2*u)
                valley = (.5+.5*cos(phase))**3
                rim = max(0,min(1,(u-2.15)*.55))
                tint((.52+.08*sin(4*u))*valley+.37*max(0,1-u*.39), rim*.24*(1-valley))
                ripple += (.078*valley-.02)*(1-rim)
            return V((4+u+ripple, (r-ripple)*cos(t),3.88+.91*(r-ripple)*sin(t)))
        return ring
    outer = [(-3,.6,0),(-2.4,3,0),(-1,4.15,0),(-.3,4.26,.12),(.55,4.2,.18),
             (.82,4.08,.17),(1.1,4.15,.17),(2.3,3.96,.18),(3.26,3.52,.21),(3.92,3.04,.35),(4.04,2.71,.36)]
    inner = [outer[-1],(4,2.53,.48),(3.72,2.31,.92),(3.26,1.92,1),(2.8,1.49,.72),(2.5,.65,.34)]
    loft(lambda i: "pink" if i<=114 else "drum",
         (roll(*p) for p in spline(outer+inner[1:],12)),84)
    bulb("lip",(6.96,0,3.8),.39,1.94,1.72)
    for i in range(14):
        t = tau*i/14
        tendril("lip",[(u, r*cos(t),3.88+.91*r*sin(t),w) for u,r,w in
                        [(7.98,2.63,.07),(7.71,2.21,.25),(7.26,1.65,.22),(7.04,1.39,.08)]])


def neck():
    def ring(x,z,r,tilt,distance):
        angle = radians(tilt)
        sway = motion.lean*max(0,min(1,(z-6)/6))
        def point(t):
            phase = distance*8.45+.53*sin(3*t+z)+.4*cos(2*t-z)
            valley = (.5+.5*cos(phase))**3
            tint((.53+.12*sin(4*distance))*valley+.37*max(0,-cos(t)))
            fold = .039*sin(phase)-.104*valley+.042*sin(3*t+z)
            return V((x+(r+fold)*cos(t)*cos(angle),sway+1.09*(r+fold)*sin(t),z-(r+fold)*cos(t)*sin(angle)))
        return point
    path = list(spline(motion.spine(),32))
    distance = 0
    rings = []
    for i,p in enumerate(path):
        if i:
            distance += (p.xy-path[i-1].xy).length
        rings.append(ring(*p,distance))
    loft("pink",rings,40)


def head():
    drum = [(-3.85,1.66),(-3.19,2.03),(-2.59,1.96),(-1.88,1.76),(0,1.71),
            (1.88,1.76),(2.59,1.96),(3.19,2.03),(3.85,1.66)]
    band("drum",(0,0,2.6),Y,[(u,r+.05*cos(13*u)) for u,r in spline(drum,10)],steps=1)
    for s in (-1,1):
        band("root",(0,.83*s,2.6),Y,[(-.29,1.67),(-.19,1.85),(.17,1.86),(.29,1.67)])
        band("drum",(.1,3.03*s,2.62),s*Y,[(-.65,1.92),(-.4,2.18),(.02,2.24),(.61,2.05),(.73,1.74),(.51,1.39)])
        for i in range(12):
            t = tau*i/12
            a,b = cos(t),sin(t)
            bulb("root",(.1+2.04*a,3.31*s,2.62+2.04*b),.39,.46,.39)
            if i in (2,3,4,6,8,10):
                tendril("pearl",[(.1+2*a,3.2*s,2.62+2*b,.32),
                                 (.06+2.46*a,3.29*s,2.62+2.46*b,.24),
                                 (-.12+3.05*a,3.58*s,2.62+(3.28 if i==3 else 2.94)*b,.01)])
        if motion.blink:
            for sign in (-1,1):
                band("drum",(.49,4.09*s,2.64),sign*Z,
                     [(.13,1.68),(.14,1.94),(.55,1.89),(1.18,1.57),(1.74,.89),(1.97,.04)])
        bulb("plum",(.49,4.09*s,2.64),1.89,1.86,1.89)


def jaw():
    bulb("dark",(.02,0,-.72),1.6,2.47,2.61)
    bulb("red",(1,0,.85),1.49,2.52,.91)
    for s in (-1,1):
        tendril("drum",[(1.68,0,-3.49,.45),(1.44,s*1.56,-3.08,.48),(.54,s*2.27,-2.18,.42),
                         (.42,s*2.36,-.38,.47),(.95,s*2.27,.88,.48),(1.75,s*1.36,1.34,.26),
                         (1.97,0,1.47,.24)])
        tendril("ivory",[(1.7,s*1.38,-3.23,.26),(2.17,s*1.39,-2.65,.22),(2.31,s*1.32,-1.91,.014)])
    for y in (-2.04,-1.21,-.41,.41,1.21,2.04):
        x=2.32-.18*y*y
        bulb("red",(x-.23,y,.72),.61,.54,.68)
        tendril("ivory",[(x-.18,y,.67,.44),(x+.18,y,.2,.41),
                          (x+.41,y,-.58-.18*y*y,.27),(x+.24,y,-1.12-.36*y*y,.013)])
    sparks()

def sparks():
    for s in (-1,1):
        tendril("spark",[(1.77,s*1.62,-2.47,.046),(1.98,s*1.27,-2.17,.07),
                          (1.99,s*1.45,-1.88,.053),(2.23,s*.99,-1.21,.026)],6)
        tendril("spark",[(1.93,s*1.56,-2.66,.06),(2.35,s*1.24,-3.24,.06),
                          (2.24,s*1.46,-3.55,.054),(2.65,s*1.37,-4.24,.005)],6)


def fork():
    f = motion.flick
    end = V((6.26-.6*abs(f),-1.93+1.6*f,-2.74+f))
    if motion.hx > 8:
        end = V((5.31,-1.01,-2.48))
    tendril("red",[(.7,0,-2,.56),(2.94,0,-2.5,.39),(min(4.84,end.x-.99),-.64+.51*f,-1.49-.28*f,.32),
                   (end.x-.42,end.y+.34,end.z+.94,.26),(*end,.235)])
    for s in (-1,1):
        tendril("red",[(*(end+.14*Z),.22),(*(end+(.22-.14*s)*X+.39*s*Y-(.17*s+.32)*Z),.193),
                       (*(end+(.49-.48*s)*X+1.04*s*Y-(.69*s+.73)*Z),.042)])


class Motion:
    # Chest shift and pitch, eye bar pivot at the upper jaw, and rear wave.
    dx = lift = pitch = lean = roll = swivel = 0
    hx, hz, tilt = 3.75, 13, -10
    breath = hump = stretch = flick = 0
    stride = blink = False
    arc = None

    def __init__(self, action, phase):
        self.attacking = action == "attack"
        self.extension = 1.3 if action!="attack" or round(phase*5) in (2,3) else 1
        self.t = t = phase*tau
        if action == "walk":
            self.stride = True
            self.hump = .86-1.19*cos(2*t+.53)
            self.stretch = 1.39*cos(2*t+.05)
            self.dx = .53*cos(2*t)
            self.hx += 1.26*cos(2*t-.52)
            self.hz += 1.32*cos(2*t+1.21)-.78
            self.lean = .88*sin(t+.8)
            self.roll = 8*sin(t+.45)
            self.tilt += 6*sin(2*t+.46)
            self.swivel = 6*cos(t)
            self.flick = sin(t+.37)
        elif action == "attack":
            # Coil, rear, hit, follow through, recover. Hand-place rings around
            # tight bends so that the outside stretches and inside compresses.
            i = round(phase*5)
            self.hx,self.hz,self.tilt,self.roll,self.swivel,self.flick = [
                (6.23,8.74,8,9,-13,.55),
                (3.34,16.64,-22,-13,9,-.44),
                (9.12,7.93,6,-8,-5,-1),
                (9.72,6.83,-7,7,-1,-.6),
                (3.68,12.37,-6,4,5,.7)][i]
            self.dx,self.lift,self.pitch,self.hump,self.stretch = [
                (-.74,0,15,-.29,.68),(-.04,.42,-12,.28,1),
                (-.51,1.04,54,1.01,-.27),(-.61,1.58,81,.46,-.68),
                (-.19,0,3,.2,-.46)][i]
            self.arc = [
                [(2.8,4.6,2.69,0),(2.38,7.3,2.32,0),(3.03,9.19,2.23,45),
                 (4.65,9.81,2.03,84),(6.28,9.71,1.83,102)],
                None,
                [(2,5.86,2.85,0),(2.45,8.4,2.52,25),(4.48,10.04,2.36,65),
                 (6.75,10.18,2.15,102),(8.31,9.29,2.09,122),(9.12,8.12,1.84,130)],
                [(1.52,5.1,3.09,22),(3.59,6.2,2.87,62),(5.94,6.67,2.58,77),
                 (8.18,7.28,2.22,85),(10.29,7.29,1.89,108)],
                None][i]
        else:
            self.breath = sin(t)
            self.hump = .29*sin(t)
            self.stretch = .22*sin(t)
            self.dx = .24*sin(t)
            self.lean = .38*(1-cos(t))
            self.hz += .67*sin(t)
            self.hx += .51*sin(2*t)
            self.roll = -7*sin(t)
            self.swivel = 8*sin(t)+4*sin(2*t)
            self.tilt += 5*sin(2*t)
            self.blink = round(phase*8)==5
            self.flick = .85*sin(2*t)-.26*(1-cos(t))

    def spine(self):
        if self.arc:
            return self.arc
        bend = .99 if self.hz>16 else 0
        return [(3+self.dx,4.6+self.lift,2.64,0),
                (3.74+self.dx,6.4+self.lift,3.06,0),
                (4.54+self.dx,8.1+(self.hz-13)*.24,2.66+.14*self.breath,0),
                (self.hx-.91-bend,10+(self.hz-13)*.68,2.15,0),
                (self.hx-1.45-.4*bend,self.hz-1,1.98,0),(self.hx-.75,self.hz+1.4,2.29,0)]


def pose(row_name, phase):
    global offset, basis, verts, faces, mats, motion, washes
    motion = Motion(row_name, phase)
    # Keep persistent data for each turn, release it across topology
    # changes. Reusing the previous row's cache can leave black materials.
    render = bpy.context.scene.render
    if render.use_persistent_data:
        render.use_persistent_data = False
        render.use_persistent_data = True
    verts,faces,mats,washes = [],[],[],{}
    offset,basis = V((0,0,0)),Matrix.Identity(3)
    sockets = abdomen()
    finish(shell)
    for i,(x,y,h) in enumerate(sockets):
        verts,faces,mats,washes = [],[],[],{}
        size = 1.08-.075*i
        spurs[i].location = .1*V((x,0,h))
        for s in (-1,1):
            tendril("pearl",[(-.08,s*y,-.19,.85*size),(-.2,s*(y+.23),.46,.73*size),
                             (-.48,s*(y+.55),1.12*size,.44*size),
                             (-1.3,s*(y+1.12),2.81*size,.018)],18)
        finish(spurs[i])
    verts,faces,mats,washes = [],[],[],{}
    basis = Matrix.Rotation(radians(motion.pitch),3,'Y')
    centre = V((4,0,3.88))
    offset = centre + V((motion.dx,0,motion.lift)) - basis @ centre
    if motion.hx > 8:
        # The lower roll draws in under the arched neck during the hit.
        basis = basis @ Matrix.Diagonal(V((.74,.89,.94)))
        offset = centre + V((motion.dx,0,motion.lift+.45)) - basis @ centre
    chest()
    finish(body)
    verts,faces,mats,washes = [],[],[],{}
    offset,basis = V((0,0,0)),Matrix.Identity(3)
    neck()
    finish(throat)
    verts,faces,mats,washes = [],[],[],{}
    jaw()
    finish(face)
    verts,faces,mats,washes = [],[],[],{}
    offset = -2.6*Z
    head()
    finish(bar)
    bar.location.z = .26
    face.location = (.1*motion.hx,.1*motion.lean,.1*motion.hz)
    face.rotation_euler.x = radians(motion.roll)
    face.rotation_euler.y = radians(motion.tilt)
    verts,faces,mats,washes = [],[],[],{}
    offset = -2.59*X
    fork()
    finish(tongue)
    tongue.location.x = .259


def part(name, parent):
    mesh = bpy.data.meshes.new(name)
    for mat in palette.values():
        mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    obj.parent = parent
    bpy.context.scene.collection.objects.link(obj)
    return obj


def finish(obj):
    # Keep object identity and shader slots stable across the full turn.
    mesh = obj.data
    mesh.clear_geometry()
    mesh.from_pydata(verts, [], faces)
    if washes:
        for channel,name in enumerate(("crease","highlight")):
            layer = mesh.attributes.new(name,"FLOAT","POINT")
            data = [0.0]*len(verts)
            for index,value in washes.items():
                data[index] = max(0,min(1,value[channel]))
            layer.data.foreach_set("value",data)
    ids = {k:i for i,k in enumerate(palette)}
    mesh.polygons.foreach_set("material_index",[ids[k] for k in mats])
    mesh.polygons.foreach_set("use_smooth",[True]*len(mats))
    mesh.update()
