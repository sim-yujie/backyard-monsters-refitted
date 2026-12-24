"""Teratorn. +X through the beak, Z up. Scale and registration in monster.json."""
from math import cos, sin, pi, tau, radians, sqrt
import bpy
from mathutils import Vector as V
from paint import paint, skin


def obj(name, parent=None, pos=(0, 0, 0), data=None):
    o = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(o)
    o.parent, o.location = parent, pos
    return o


def loft(name, parent, mat, rings, loop=False, sub=1, cap=True):
    n, m = len(rings), len(rings[0])
    faces = []
    for i in range(n if loop else n-1):
        a, b = m*i, m*((i+1) % n)
        for j in range(m):
            k = (j+1) % m
            faces.append((a+j, a+k, b+k, b+j))
    if not loop and cap:
        faces.extend([tuple(reversed(range(m))), tuple(range((n-1)*m, n*m))])
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([v for ring in rings for v in ring], [], faces)
    mesh.materials.append(mat)
    mesh.polygons.foreach_set("use_smooth", [True]*len(faces))
    o = obj(name, parent, data=mesh)
    if sub:
        o.modifiers.new("Round", "SUBSURF").levels = sub
        o.modifiers[0].render_levels = sub
    return o


def circle(n):
    return [tau*i/n for i in range(n)]


def pipe(parent, mat, path, axis=(0, 1, 0), name="Quill", sub=1, loop=False, n=10):
    pts = [V(p[:3]) for p in path]
    rings = []
    for i, (p, spec) in enumerate(zip(pts, path)):
        tangent = (pts[(i+1)%len(pts) if loop else min(i+1,len(pts)-1)]
                   - pts[i-1 if loop else max(0,i-1)]).normalized()
        u = tangent.cross(V(axis)).normalized()
        v = u.cross(tangent)
        rings.append([p + v*spec[3]*cos(a) + u*spec[-1]*sin(a) for a in circle(n)])
    return loft(name, parent, mat, rings, loop, sub)


def oval(parent, mat, p, r):
    rings = [[(r[0]*cos(t)*cos(a), r[1]*cos(t)*sin(a), r[2]*sin(t))
              for a in circle(24)] for t in [pi*(i/14-.5) for i in range(15)]]
    o = loft("Oval", parent, mat, rings, sub=0)
    o.location = p
    return o


def color(name, rgb, glow=0):
    m = paint(name, rgb, rgb, wear=.04)
    sh = m.node_tree.nodes['Principled BSDF']
    sh.inputs['Emission Color'].default_value = (*rgb,1)
    sh.inputs['Emission Strength'].default_value = glow
    return m


def lip(a):
    return V((.888+.068*cos(a)-.384*sin(a)**2, .365*sin(a)*(1-.13*cos(4*a)), .472*cos(a)))


def srgb(code):
    return V([((v/255+.055)/1.055)**2.4 if v>10 else v/3294.6 for v in bytes.fromhex(code)])


def pigment(name, strength, opacity=1, rough=.79):
    """Multiply the painted ground by the pattern travelling on the skin."""
    m = paint(name,(.56,.48,.66),(1,.95,.84),wear=.18,roughness=rough,scale=6)
    tree = m.node_tree
    shader = tree.nodes["Principled BSDF"]
    attr = tree.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "Pigment"
    mix = tree.nodes.new("ShaderNodeMixRGB")
    mix.blend_type = 'MULTIPLY'
    mix.inputs[0].default_value = 1
    base = shader.inputs["Base Color"]
    tree.links.new(base.links[0].from_socket,mix.inputs[1])
    tree.links.new(attr.outputs["Color"],mix.inputs[2])
    tree.links.new(mix.outputs[0],base)
    tree.links.new(attr.outputs["Color"],shader.inputs["Emission Color"])
    shader.inputs["Emission Strength"].default_value = strength
    shader.inputs["Alpha"].default_value = opacity
    return m


def tint(o, colors):
    a = o.data.color_attributes.new(name="Pigment",type="FLOAT_COLOR",domain="POINT")
    a.data.foreach_set("color", [v for rgb in colors for v in (*rgb,1)])
    return o


def blend(a,b,t):
    return V(a).lerp(V(b), min(1,max(0,t)))


def membrane(parent,s,small):
    # Arched cross sections. Map the main veins along the span and
    # stagger the cross veins so the panels fan out from the hinge.
    # Local X is the spar. Each blade can twist about it at the shoulder.
    span = 1.30 if small else 1.805
    rings, colors = [], []
    steps, sections = 156, 144
    for i in range(steps+1):
        t = i/steps
        w = (.195 if small else .244)*sqrt(max(.0001,t*(1-t)))*2*(.5+t)
        ring = []
        for a in circle(sections):
            u = cos(a)
            twist = .88*(t-.52)
            width = w*u+.038*sin(t*t*tau)
            bow = .078*sin(pi*t)*(1-u*u)+.009*sin(a)
            ring.append((span*t, width*cos(twist)-bow*sin(twist),
                         width*sin(twist)+bow*cos(twist)))
            y = 2.15*u+.23*sin(5*t)+.22*u*sin(11*t)
            x = t*5 + .16*sin(6*u+t*6)+.145*sin(pi*y)
            edge = min(abs(y-round(y))*.19,
                       abs(x-round(x))*.255 if t>.34 else 1,
                       (1-abs(u))*.327, (1-t)*1.12)
            amber = blend(srgb("ba6296"),srgb("d7b678")*V((2.08,1.52,.919)),.57-u*.62+sin(t*4)*.36)
            field = blend(srgb("564259"),amber,t*2.3)
            spot = min(((t-.79-.073*cos(4*u))/.037)**2+((u-k)/.126)**2
                       for k in (-.76,-.46,-.04,.34,.67))
            field = blend(field,(1.45,1.12,.68),1.8-spot)
            vein = blend(srgb("392241"),srgb("85505b"),t*.89)
            colors.append(blend(vein,field,(edge-.006)*70))
        rings.append(ring)
    return tint(loft("Hindwing" if small else "Forewing",parent,glass,rings,sub=0),colors)


def plume(parent, start, mid, end, width, axis, hue, twist=0):
    """Cambered vane, curled point and a light shaft down the ridge."""
    a,b,c = map(V,(start,mid,end))
    rings, colors = [], []
    for t,r in [(0,.26),(.22,.87),(.48,1),(.72,.79),(.88,.39),(.967,.1),(1,.008)]:
        p = a.lerp(b,t).lerp(b.lerp(c,t),t)
        along = (b-a).lerp(c-b,t).normalized()
        up = along.cross(V(axis)).normalized()
        across = up.cross(along)
        ring = []
        for angle in circle(16):
            u = cos(angle)
            h = (.47-.32*abs(u))*sin(angle) + twist*t*u
            ring.append(p + width*r*(across*u + up*h))
            v = blend(srgb("021401" if hue.x>.1 else "032632"),hue,(1-.94*abs(u))*(.16+.94*sin(1.94*t)))
            colors.append(blend(v,(.22,1,.64),.44*(1-abs(u)*5)*sin(2.38*t)))
        rings.append(ring)
    tint(loft("Vane",parent,feather,rings),colors)


def plumage():
    global train, crown
    train = obj("Train",body,(-.464,0,-.244))
    jade, peacock, blue = srgb("85b663")*V((.302,1.74,.54)), V((.002,.72,.406)), srgb("3a858d")*V((.45,2.26,2.74))
    # Five splayed, uneven tips with negative space between the barbs.
    for j, (x,y,z,w) in enumerate([(-.723,-.374,-.34,.096),(-.976,-.192,-.447,.113),
                                  (-1.127,.012,-.62,.118),(-.922,.201,-.549,.115),
                                  (-.743,.359,-.256,.089)]):
        plume(train,(.221,y*.244,.026),(-.479,y*.823,.037-.064*abs(j-2)),
              (x,y,z),w,(0,1,0),[blue,peacock,blue,peacock,blue][j],(j-2)*.173)
    # Chevron rows. Outer barbs end higher and angle in towards the spine.
    for i in range(4):
        x = .239-.157*i
        z = .74-.216*i
        for s in (-1,1):
            width = .185-.019*i+.012*s*(-1)**i
            y = s*(.268-.041*i)
            plume(body,(x,y*.79,z-.193),(x-.52,y,z+.086),
                  (x-.979+.022*s,y*.491,z-.29+.029*s*(-1)**i),
                  width,(0,1,0),[peacock,blue,blue,peacock][i],s*.172)
            if i < 3:
                plume(body,(x+.026,y,z-.276),(x-.497,y*1.704,z+.021),
                      (x-.851,y*1.363,z-.14-.032*s),
                      width*.791,(0,1,0),blue if i!=1 else peacock,s*.18)
        plume(body,(x,.003,z-.077),(x-.579,.014*(-1)**i,z+.168),
              (x-1.039,.02*(-1)**i,z-.403),.078-.008*i,(0,1,0),jade)
    for j in (-1,1):
        plume(body,(.265,.283*j,.312),(-.096,.657*j,.337),
              (-.51,.408*j,-.118),.145,(.5,0,-1),peacock)
        plume(body,(.066,.283*j,.153),(-.29,.446*j,.119),
              (-.69,.275*j,-.235),.124,(.5,0,-1),blue)
        plume(body,(-.176,.211*j,.066),(-.661,.384*j,-.122),
              (-.961,.21*j,-.537),.135,(.51,0,-1),peacock)
    for j in range(-2,3):
        plume(head,(.26,j*.108,.712),(.033,j*.179,1.009-.035*j*j),
              (-.414+.041*abs(j),j*.178,.723-.028*j*j),.135,
              (0,1,0),blue if j%2 else peacock)
    crown = obj("Ruff",head,(.24,0,.56))
    for j in range(-3,4):
        k = abs(j)
        plume(crown,(.215,j*.064,.024),(.069,j*.172,.573-.016*k*k),
              (-.249+.03*j,j*.181,.717-.031*k*k+.053*sin(5*j+.3)),
              .144-.008*k,(0,1,0),[blue,peacock,blue,peacock][k],.039*j)
        plume(crown,(.063,j*.078,.044),(-.284,j*.166,.578-.031*k*k),
              (-.49+.024*j,j*.166,.378-.036*k*k+.02*j),
              .12,(0,1,0),[peacock,blue,peacock,blue][k])
    # An uneven crown and swept ear coverts round off the skull behind the eyes.
    for j in range(-3,4):
        k = abs(j)
        plume(head,(.57,j*.087,.646),(.343,j*.17,1.053-.013*k*k),
              (.04+.037*j,j*.177,1.018-.023*k*k+.049*sin(4*j)),
              .115-.006*k,(0,1,0),peacock if j%2 else blue,.067*j)
    for s in (-1,1):
        for j in range(3):
            plume(head,(.573,s*.303,.662-.09*j),(.404,s*(.531+.063*j),.921-.127*j),
                  (.088,s*(.438+.061*j),.906-.114*j),.117,
                  (0,.64*s,.77),[blue,peacock,blue][j])
        def cheek(a,b,c,w,hue,axis=(0,0,1)):
            plume(head,*[(x,s*y,z) for x,y,z in (a,b,c)],w,axis,hue)
        for i in range(3):
            cheek((.385,.384,.47-.119*i),(.203,.617,.406-.102*i),
                  (-.135,.596,.336-.103*i),.104,[peacock,blue,jade][i])
            x = .28-.19*i
            y = .487-.108*i
            z = .175-.164*i
            plume(body,(x,.56*y*s,z-.012),(x-.315,1.33*y*s,z+.055),
                  (x-.692,(y-.102)*s,z-.413),.169-.018*i,(.7,0,-.7),
                  [jade,peacock,blue][i])
            plume(body,(x,.58*y*s,z-.137),(x-.27,1.168*y*s,z-.203),
                  (x-.49,(y-.112)*s,z-.58),.124,(.686,0,-.72),jade if i==0 else blue)
        for i in range(4):
            z = .41-i*.157
            cheek((.561,.321,z+.032),(.465,.562,z-.085),(.19,.582,z-.17),.134,
                  [peacock,jade,peacock,jade][i])
        for j in range(3):
            for i in range(3):
                x = .56-j*.215
                z = .69-i*.102-j*.032
                cheek((x,.22,z-.042),(x-.18,.43+i*.053,z+.07),
                      (x-.31-i*.04,.36+i*.09,z+.21-i*.065),.105,
                      [blue,peacock,blue][(i+j)%3],(.36,0,1))
        for j in range(3):
            z = .36-j*.162
            cheek((.529,.36,z),(.49,.608,z-.063),(.306,.586,z-.098),.073,jade)
        for j in range(2):
            cheek((.458-j*.26,.27,.657),(.36-j*.27,.45,.81),
                  (.26-j*.28,.405,.945),.058,blue)
    for i in range(-2,3):
        plume(head,(.75,.08*i,.676),(.53,.12*i,1.024-.028*i*i),
              (.19,.127*i,1.061-.044*i*i),.096,(0,1,0),peacock if i%2 else blue)


def mouth():
    global maw, flame
    maw = obj("Gape",head)
    gum = skin("Gum",(.569,.102,.015),(.31,.031,.005),(.062,.004,.002))
    ivory = color("Fang",(1,.863,.611),.16)
    flame = pigment("Embers",1.35)
    colors, rings = [], []
    for i in range(37):
        r = 1-i/36.01
        ring = []
        for a in circle(96):
            x,y,z = lip(a)
            ring.append((x*r+.784*(1-r)-.083*sin(pi*r),y*r,z*r))
            y,z = y*r,z*r
            b = 1-r + sin(pi*r)*(.066*sin(8*a+r*9)+.045*sin(17*a+r*4))
            b += .166*sin(53*y+2*sin(18*z))*sin(28*z+cos(38*y))
            v = blend((.057,.001,.001),(.827,.037,.001),(b-.239)*4.36)
            v = blend(v,(1,.222,.001),(b-.459)*3.68)
            colors.append(blend(v,(1,.83,.021),(b-.691)*4.37))
        rings.append(ring)
    tint(loft("Furnace",maw,flame,rings,sub=0,cap=False),colors)
    def rim(mat,dx,r,w):
        pipe(maw,mat,[(x+dx,y*r,z*r,w) for x,y,z in map(lip,circle(64))],
             axis=(1,0,0),loop=True,name="Lip")
    rim(gum,0,1,.055)
    rim(bronze,.046,1.102,.042)
    rim(gum,.047,.97,.028)
    # Mandible projects below the recessed flame, independently of the breast.
    pipe(maw,bronze,[(.236,0,-.244,.27,.155),(.46,0,-.44,.367,.136),
                     (.704,0,-.517,.298,.108),(.938,0,-.496,.133,.058),
                     (1.005,0,-.409,.014)],name="Lower bill",sub=2)
    for i,a in enumerate(circle(28)):
        x,y,z = lip(a)
        length = .275+.035*cos(i*pi)
        pipe(maw,ivory,[(x+dx,y*(1-u),z*(1-u),w) for u,w,dx in
             [(0,.038,.026),(.07,.049,.071),(length*.78,.021,.092),(length,.002,.064)]],
             axis=(1,0,0),name="Fang")


def face():
    global eyes
    eyes = {}
    black = color("Jet",(.0003,.00015,.00023))
    sh = black.node_tree.nodes['Principled BSDF']
    sh.inputs["Roughness"].default_value = .21
    sh.inputs["Specular IOR Level"].default_value = .25
    glint = color("Star",(1,1,.91),2)
    shade = skin("Eye fold",(.48,.174,.062),(.19,.052,.031),(.058,.008,.013))
    brow = skin("Socket",srgb("ffd4a0"),srgb("b78068"),srgb("623129"),crease=.56)
    for s in (-1,1):
        eye = obj("Eye",head,(.648,s*.279,.614))
        eye.rotation_euler.z = s*.79
        eye.rotation_euler.y = -.16
        oval(eye,brow,(0,0,-.013),(.147,.224,.201))
        oval(eye,shade,(.075,0,.008),(.083,.186,.157))
        for z,w in [(-.066,.025),(0,.034)]:
            pipe(eye,brow,[(.083,.188*sin(a),z+.161*cos(a),w) for a in circle(32)],
                 axis=(1,0,0),loop=True,name="Lid")
        pupil = eyes[s] = obj("Pupil",eye,(.072,0,.008))
        oval(pupil,black,(0,0,0),(.145,.17,.15))
        oval(pupil,glint,(.13,-.025*s,.049),(.019,.025,.023))
    bill = skin("Marigold",srgb("ffcc3b")*1.35,srgb("ef7407")*1.19,srgb("903408"),crease=.42)
    pipe(head,bill,[(.52,0,.54,.28,.19),(.75,0,.599,.253,.183),
                    (.917,0,.577,.18,.148),(1.127,0,.534,.095,.096),
                    (1.193,0,.425,.034,.042),(1.155,0,.333,.003)],name="Bill",sub=2)
    pipe(head,bill,[(.863,0,.662,.097),(.897,0,.79,.056),(.861,0,.88,.004)],name="Egg tooth")
    for s in (-1,1):
        oval(head,bronze,(.864,.132*s,.664),(.061,.029,.025)).rotation_euler.y=.45
        pipe(head,bill,[(.692,.222*s,.538,.029),(.843,.183*s,.557,.026),
                        (1.08,.082*s,.51,.014),(1.165,.006*s,.396,.003)],name="Cere")
    horn = paint("Horn",srgb("9e4f0e"),srgb("ffdc7d"),scale=2.2)
    pipe(head,horn,[(.173,0,.734,.12),(.219,0,1.006,.133),(.18,0,1.197,.077),
                    (.077,0,1.344,.003)],name="Horn")


def legs():
    global feet, thighs
    feet, thighs = {}, {}
    for s in (-1,1):
        thighs[s] = pipe(root,bronze,[(0,0,-.14,.127),(0,0,.18,.153),
                       (0,0,.77,.121),(0,0,1.11,.08)],name="Haunch")
        knee = feet[s] = obj("Knee",root,(-.13,.34*s,-.45))
        pipe(knee,gold,[(0,0,0,.101),(-.055,.07*s,-.235,.074),
                        (.04,.11*s,-.29,.055),(.135,.123*s,-.589,.051)],name="Shank")
        oval(knee,gold,(.13,.123*s,-.55),(.074,.066,.065))
        for d in (-1,1):
            y = s*.123
            pipe(knee,gold,[(.13,y,-.547,.053),(.20,y+.089*d,-.552,.049),
                            (.268,y+.132*d,-.634,.036)],name="Toe")
            pipe(knee,claw,[(.237,y+.121*d,-.605,.046),(.312,y+.162*d,-.654,.037),
                            (.275,y+.166*d,-.778,.003)],name="Claw")


def build():
    global body, root, neck, head, wings, feather, glass, gold, bronze, claw
    root = obj("Root")
    body = obj("Body",root)
    neck = obj("Neck",root)
    head = obj("Head",neck,(-.4,0,-.173))
    feather = pigment("Plumage",.095)
    glass = pigment("Membrane",.53,.945)
    gold = paint("Honey",srgb("f5a010"),srgb("ffdf65")*1.22,wear=.18,streak=1.45,scale=3.7)
    enamel = gold.node_tree.nodes["Principled BSDF"]
    enamel.inputs["Emission Color"].default_value = (1,.4,.001,1)
    enamel.inputs["Emission Strength"].default_value = .16
    bronze = paint("Sienna",(.24,.046,.012),(.51,.117,.028))
    claw = paint("Claw",(.019,.004,.013),(.155,.037,.01),wear=.21)
    teal = skin("Down",srgb("46af97"),srgb("1b5d69"),srgb("032533"))
    tan = skin("Belly",srgb("ffc662"),srgb("bc6924"),srgb("54200b"),crease=.66)
    rings = [[lip(a) for a in circle(48)]]
    for x,z,w,h in [(.493,.102,.432,.565),(.32,.173,.498,.683),
                    (.1,.217,.392,.503),(-.066,.241,.247,.305),(-.113,.24,.01,.01)]:
        rings.append([(x+.076*cos(a),w*sin(a),z+h*cos(a)) for a in circle(48)])
    loft("Skull",head,teal,rings,sub=2,cap=False)
    # A diagonal breast and narrow rump. The neck pivots inside the broad end.
    pipe(body,teal,[(.378,0,.396,.222,.246),(.207,0,.213,.471,.501),
                    (-.041,0,-.05,.386,.491),(-.402,0,-.296,.264,.318),
                    (-.727,0,-.447,.149,.19),(-.881,0,-.545,.042)],
         name="Breast",n=24,sub=2)
    for j in range(5):
        rib=oval(body,tan,(.393-.144*j,0,-.18-.082*j),
                 (.134,.436-.049*j,.368-.01*j))
        rib.rotation_euler.y=-.502
    plumage()
    mouth()
    face()
    legs()
    wings = {}
    for s in (-1,1):
        oval(body,teal,(-.045,.3*s,.34),(.239,.138,.176))
        for j in range(2):
            hinge = obj("Hinge",root)
            wing = wings[s,j] = obj("Spar",hinge)
            membrane(wing,s,j)
    for m in bpy.data.materials:
        if not m.node_tree:
            continue
        m.cycles.emission_sampling = "NONE"
        if m.name != "Jet" and m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value < .89:
            m.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = .082
    # Poses only transform meshes. Evaluate the rounded surfaces once.
    deps = bpy.context.evaluated_depsgraph_get()
    frozen = [(o, bpy.data.meshes.new_from_object(o.evaluated_get(deps)))
              for o in bpy.context.scene.objects if o.modifiers]
    for o, mesh in frozen:
        o.modifiers.clear()
        o.data = mesh
    return root



# x, z, pitch relative to the sloping back, length, depth, forewing
# elevation, sweep behind shoulder, leg reach, train lift, heat.
FLIGHT = [
    (.162,1.32, -6,1,1, 39,42, -6, -3,1.45),
    (.16,1.29, -3,1,.98,19,40,-2, -6,1.12),
    (.16,1.34,  3,1,.97,-32,35,-4, -1,1.28),
]
STRIKE = [
    (.09,1.374,  1,1.045,.862,35,42, -6, -3,.82),
    (-.07,1.15,-16,.96,1.03,45,49,29,  0,1.67),
    (.154,1.472,  24,1.195,.77, 20,35,68, -8,3.65),
    (.18,1.328,  23,1.158,.805, 21,36,67, -7,2.22),
    (.2,1.28,   -3,1,.95,34,41,  7, -5,1.42),
]


def drive(node, channel, index, target, source, expression):
    driver = node.driver_add(channel, index).driver
    angle = driver.variables.new()
    angle.name = "a"
    angle.type = "SINGLE_PROP"
    angle.targets[0].id = target
    angle.targets[0].data_path = source
    driver.expression = expression


def bind_heading():
    # The kit creates the turntable and camera after build(). The neck
    # looks over the shoulder as the face recedes, symmetrically about rear.
    if neck.animation_data:
        return
    turn = "rotation_euler[2]"
    drive(neck, "rotation_euler", 2, root.parent, turn, "-2.84*cos(a)*max(0,sin(a))**1.6")
    # Bring the cheek clear of the shoulder at the peak of the head turn.
    drive(head, "location", 0, neck, turn, "-.4+.163*a*a")
    drive(crown, "scale", 2, root.parent, turn, ".639+.538*max(0,sin(a))**3")
    for (s, j), wing in wings.items():
        # Sweep clear of the eye and separate the two tips in side views.
        drive(wing.parent, "rotation_euler", 2, root.parent, turn,
              f"{s} * (cos(a)**2 * (.234 + .63 * max(0,sin(a))) - .158*sin(a)**5)")
        drive(wing.parent, "rotation_euler", 0, root.parent, turn,
              f"{s}*.159*sin(a) - .194*cos(a)")
        # Lift the two wings clear of the back on the rear approaches.
        raised = wing.driver_add("rotation_euler", 1).driver
        for key, target, prop in [("a",root.parent,turn),("base",wing.parent,'["base"]'),("lift",wing.parent,'["lift"]')]:
            var = raised.variables.new()
            var.name = key
            var.type = "SINGLE_PROP"
            var.targets[0].id = target
            var.targets[0].data_path = prop
        raised.expression = (f"-base-lift*(max(0,sin(a))**.54*(1-.84*sin(a)**6)"
                             f"-{s}*.612*cos(a)**3*max(0,min(1,(sin(a)+.24)*4)))")
        # Preserve the physical stroke along the spar. Roll only around
        # its long axis to present the cambered surface to the camera.
        track = wing.constraints.new("LOCKED_TRACK")
        track.target = bpy.context.scene.camera
        track.lock_axis = 'LOCK_X'
        track.track_axis = 'TRACK_Z'


def pose(name, phase):
    perched = name == "perch"
    t = phase*tau
    roll = shift = blink = 0
    if perched:
        i = round(8*phase)
        roll = [0,2,6,10,5,-3,-4,-2][i]
        shift = .038*sin(t)
        blink = [0,0,0,.12,.97,.15,0,0][i]
        flap = [19,24,18,26,43,17,25,18][i]
        sweep = [48,45,49,46,42,50,45,49][i]
        x,z = .105+.027*sin(t),1.158+.049*sin(t)
        pitch,leg,lift = -4-4*sin(t),0,5*cos(t)
        sx,sz = .91-.022*sin(t),.975+.048*sin(t)
        heat = [1.04,1.34,.86,1.14,.68,1.56,1.28,.93][i]
    else:
        frames = STRIKE if name == 'attack' else FLIGHT
        x,z,pitch,sx,sz,flap,sweep,leg,lift,heat = frames[round(phase*len(frames))]
    body.location = (x,shift,z)
    body.rotation_euler = (radians(roll),radians(pitch),0)
    body.scale = (sx,1+.15*(1-sz),sz)
    train.rotation_euler.y = radians(lift)
    flame.node_tree.nodes['Principled BSDF'].inputs["Emission Strength"].default_value = heat
    gape = max(0,heat-1.5)
    maw.scale = (1,1+.096*gape,1+.016*gape)
    lunge = max(0,(pitch-8)/16)
    neck.location = body.matrix_basis @ V((.523+.137*lunge,0,.413+.288*lunge))
    neck.rotation_euler.x = radians(roll)
    neck.rotation_euler.y = radians((-6 if perched else -11)+.5*pitch-15*lunge)
    neck.scale = (1,1+.067*lunge,.984+.46*(sz-1)+.064*lunge)
    for s in (-1,1):
        eyes[s].scale.z = 1-blink
        if perched:
            feet[s].location = (0,s*.34,.77)
            feet[s].rotation_euler = (0,0,0)
        else:
            feet[s].location = body.matrix_basis @ V((.027+.489*lunge,(.28+.096*lunge)*s,-.543-.14*lunge))
            feet[s].rotation_euler = (s*(.163+.25*lunge),radians(-leg-s*(8-3*lunge)),0)
        feet[s].scale = (1,1,1+.441*lunge)
        upper = thighs[s]
        upper.location = body.matrix_basis @ V((.014+.128*lunge,s*.229,-.347))
        bone = feet[s].location-upper.location
        upper.scale.z = bone.length
        upper.rotation_mode = 'QUATERNION'
        upper.rotation_quaternion = V((0,0,1)).rotation_difference(bone)
        for j in range(2):
            wing = wings[s,j]
            wing.parent.location = body.matrix_basis @ V((-.006-.088*j-.089*lunge,.331*s,.408-.108*j+.078*lunge))
            elevation = radians(flap-(20 if perched else 32-23*lunge)*j)
            azimuth = radians(sweep+4*j)
            wing.parent["lift"] = (.53 if j==0 else .226)*min(1,max(0,(flap-20)/13))
            wing.rotation_mode = 'XYZ'
            wing.parent["base"] = elevation
            wing.rotation_euler.z = s*(pi/2+azimuth)
            wing.scale = (.882 if perched else 1.015-.046*lunge,1.13,1)
    bind_heading()
