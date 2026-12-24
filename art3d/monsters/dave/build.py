"""D.A.V.E. The chassis uses 16 modelling units per world unit."""
from math import cos, sin, tau, pi, radians
import bmesh
import bpy
from paint import paint


def part(parent, name, pos=(0, 0, 0), data=None):
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent, obj.location = parent, pos
    return obj


def loft(parent, name, rings, mat, bevel=0, closed=False, smooth=False):
    """Join matching perimeter loops. Close the profile for hollow castings."""
    n = len(rings[0])
    k = len(rings)
    verts = [v for ring in rings for v in ring]
    faces = []
    for i in range(k if closed else k-1):
        for j in range(n):
            a, b = i*n, (i+1) % k*n
            nxt = (j+1) % n
            faces.append((a+j, a+nxt, b+nxt, b+j))
    if not closed:
        faces.extend([list(range(n)), list(range(len(verts)-n, len(verts)))])
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(data)
    bm.free()
    data.materials.append(mat)
    obj = part(parent, name, data=data)
    if smooth:
        for face in data.polygons:
            face.use_smooth = True
    if bevel:
        if mat in (plate, armour, shade, shoe_metal, belt, rim) or mat in jaw.values():
            data.materials.append(steel if mat != belt else rim)
        mod = obj.modifiers.new("Rolled edge", 'BEVEL')
        mod.width, mod.segments = bevel, 3
        mod.harden_normals = True
        if len(data.materials)>1:
            mod.material = 1
        obj.modifiers.new("Facets", 'WEIGHTED_NORMAL')
    return obj


def lathe(parent, name, pos, profile, mat, axis='Z', closed=False, n=32):
    rings = [[(r*cos(tau*i/n), r*sin(tau*i/n), z) for i in range(n)] for z, r in profile]
    obj = loft(parent, name, rings, mat, closed=closed, smooth=True)
    obj.location = pos
    if axis == 'X':
        obj.rotation_euler.y = pi/2
    if axis == 'Y':
        obj.rotation_euler.x = -pi/2
    return obj


def drum(parent, pos, r, length, mat, axis='Z', lip=.18):
    d = length/2
    b = min(lip, r*.32, d*.7)
    return lathe(parent, "Boss", pos, [(-d, r*.5), (-d, r-b), (-d+b, r),
                 (d-b, r), (d, r-b), (d, r*.5)], mat, axis)


def extrude(parent, shape, profile, mat, bevel=.1, closed=False):
    return loft(parent, "Casting", [[(x, y*r, z*r) for y, z in shape] for x, r in profile],
                mat, bevel, closed)


def worn(name, base, *, metal=.47, wear=.3, scale=3, rough=.46, stains=(), seams=False, foot=False):
    """Modulate the kit wash with soft oxide along joins and below bolt heads.

    Stains are (u, v, half width, length) in the casting's Y/Z projection.
    """
    mat = paint(name, base, tuple(v*.22 for v in base), metal=metal, wear=wear,
                scale=scale, roughness=rough, streak=1.35)
    tree = mat.node_tree
    nodes = tree.nodes
    shader = nodes["Principled BSDF"]
    shader.inputs["Specular IOR Level"].default_value = .19
    mask = next(n for n in nodes if n.type == "MAP_RANGE")
    mask.inputs["From Min"].default_value = .31
    mask.inputs["From Max"].default_value = .75
    xyz = next(n for n in nodes if n.type == 'SEPXYZ')
    gradient = xyz.outputs["Z"].links[0].to_node
    gradient.inputs[1].default_value = (.42, .28, .32, 1)
    gradient.inputs[2].default_value = (1.22, 1.13, .98, 1)
    ao = next(n for n in nodes if n.type == "AMBIENT_OCCLUSION").outputs["AO"]
    # Keep the warm light on exposed bevels and darken recessed corners.
    ao_mix = shader.inputs["Base Color"].links[0].from_node
    ao_mix.inputs[0].default_value = .92

    def node(kind, inputs, operation=None):
        n = nodes.new("ShaderNode"+kind)
        if operation:
            n.operation = operation
        for index, val in inputs.items():
            if isinstance(val, bpy.types.NodeSocket):
                tree.links.new(val, n.inputs[index])
            else:
                n.inputs[index].default_value = val
        return n.outputs[0]

    def op(action, a, b=0):
        return node("Math", {0:a, 1:b}, action)

    def ramp(value, low, high):
        return node("MapRange", {"Value":value, "From Min":low, "From Max":high})

    coords = next(n for n in nodes if n.type == 'TEX_COORD').outputs["Generated"]
    u, v = xyz.outputs[1], xyz.outputs[2]
    # Warm the reflected sky in the oily metal. Keep the glass, cavities
    # and enamel independent of this wash.
    warmth = (1.31, 1.17, 1.02, 1) if name in (
        "Nickel", "Flaked steel", "Scraped edges", "Scoured ridge", "Blued steel"
    ) else (1.68, 1.26, .756, 1)
    wash = node("MixRGB", {0:1, 1:ao_mix.outputs[0], 2:warmth})
    wash.node.blend_type = "MULTIPLY"
    tree.links.new(wash, shader.inputs["Base Color"])
    # Broad variations follow the metal. Fine mineral pitting breaks up the sheen.
    chip = node("TexNoise", {"Vector":coords, "Scale":9.5, "Detail":3, "Distortion":.31})
    contrast = ramp(chip, .27, .71)
    tree.links.new(node("MixRGB", {0:contrast, 1:(rough-.17,)*3+(1,), 2:(rough+.2,)*3+(1,)}),
                   shader.inputs["Roughness"])
    pit = nodes.new("ShaderNodeBump")
    pit.inputs["Strength"].default_value = .32
    pit.inputs["Distance"].default_value = .005
    tree.links.new(chip, pit.inputs["Height"])
    tree.links.new(pit.outputs["Normal"], shader.inputs["Normal"])
    if not seams:
        return mat
    brush = node("VectorMath", {0:coords, 1:(8, 12, 1.9)}, "MULTIPLY")
    grain = node("TexNoise", {"Vector":brush, "Scale":1, "Detail":2, "Distortion":.18})
    run = op("MULTIPLY", ramp(v, .36, 0), .91)
    if stains:
        edge = ramp(op("ABSOLUTE", op("SUBTRACT", u, .5)), .36, .505)
        run = op("MAXIMUM", run, op("MULTIPLY", edge, .65))
    for x, z, width, length in stains:
        side = ramp(op("ABSOLUTE", op("SUBTRACT", u, x)), width, 0)
        fall = op("MULTIPLY", ramp(v, z-length, z), ramp(v, z+.08, z))
        run = op("MAXIMUM", run, op("MULTIPLY", side, fall))
    wet = op("MULTIPLY", run, ramp(grain, .17, .55))
    wet = op("MAXIMUM", wet, op("MULTIPLY", op("SUBTRACT", 1, ao), .5))
    if foot:
        # Soak the bases of the teeth up past the bottom row of fasteners.
        wet = op("MAXIMUM", wet, op("MULTIPLY", ramp(v, .57, .08), .93))
    surface = ao_mix.inputs[1].links[0].from_socket
    tint = node("MixRGB", {0:contrast, 1:(.123,.028,.004,1), 2:(.65,.153,.021,1)})
    tree.links.new(node("MixRGB", {0:wet, 1:surface, 2:tint}), ao_mix.inputs[1])
    return mat


def materials():
    global steel, plate, jaw, brass, gold, rim, belt, enamel, red, white
    global shade, armour, shoe_metal, oxide, dark, black, tip, glint, weld
    steel = worn("Nickel", (.69,.546,.418), wear=.48, rough=.36)
    plate = worn("Flaked steel", (.51,.36,.256), seams=True)
    jaw = {}
    for s in (-1, 1):
        jaw[s] = worn("Scraped edges", (.78,.59,.455), metal=.35, wear=.47,
                      seams=True, foot=True, stains=[(.5+s*.275,.49,.13,.41), (.5+s*.275,.12,.1,.16)])
    tip = worn("Blued steel", (.082,.048,.037), metal=.73, rough=.29, wear=.19)
    glint = worn("Scoured ridge", (.81,.6,.383), wear=.6, rough=.28)
    rim = worn("Collar", (.435,.27,.164), metal=.58, wear=.46, rough=.35)
    armour = worn("Salvaged iron", (.26,.125,.062), seams=True)
    shade = worn("Lower fold", (.21,.095,.048))
    weld = worn("Weld", (.28,.075,.012), rough=.59)
    shoe_metal = worn("Worn tracks", (.206,.132,.093), wear=.24, metal=.14, rough=.8)
    oxide = worn("Oxide", (.595,.171,.031), seams=True, rough=.57, metal=.2)
    dark = worn("Gunmetal", (.053,.025,.012), wear=.077)
    belt = worn("Track shoes", (.119,.067,.032), wear=.21, rough=.6)
    black = paint("Recess", (.0015,.00055,.0008), (.003,.001,.001), wear=0, roughness=1)
    black.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = .035
    brass = worn("Rings", (.315,.113,.025), wear=.38, rough=.38)
    gold = paint("Warning", (1,.60,.003), (.97,.37,.002), wear=.07)
    enamel = paint("Glass", (.34,.001,.001), (.15,0,0), wear=.006, roughness=.3)
    red = paint("Lens", (.48,.0004,.001), (.35,0,0), wear=.003)
    white = paint("Filament", (1,.71,.38), (1,.32,.17))
    for mat, colour, strength in [(enamel, (1,0,0,1), .17), (red, (1,.001,0,1), .62),
                                  (white, (1,.54,.26,1), 3), (gold, (1,.42,0,1), .34)]:
        node = mat.node_tree.nodes["Principled BSDF"]
        node.inputs["Emission Color"].default_value = colour
        node.inputs["Emission Strength"].default_value = strength


def bolt(parent, pos, radius=.4, mat=None, axis='X'):
    return drum(parent, pos, radius, radius*.92, mat or brass, axis)


def crown():
    lathe(body, "Cap", (0, 0, 0), [(17.8, 9.8), (18, 11.1), (21, 11.5), (23, 11),
          (25, 9.6), (27, 6), (28, 2)], oxide)
    drum(body, (0, 0, 18.3), 11.4, 1.2, black)
    horn = part(body, "Crest", (-1.4, 0, 26.4))
    drum(horn, (0, 0, .4), 6.68, 1.94, dark)
    drum(horn, (0, 0, 1.32), 6.36, .92, brass)

    def sweep(t, a, extra=0):
        radius = 5.79*(1-t)**.84 + .04 + extra
        tilt = .14 + .84*t
        return (-1.5*t-9.3*t*t + radius*cos(a)*cos(tilt), radius*sin(a),
                1.53+16*t-1.55*t*t + radius*cos(a)*sin(tilt))

    # The outer rolled edge of each plate overlaps a recessed joint.
    for start, end, offset, mat in [(0, .5, 0, plate), (.48, .54, -.15, dark),
                                    (.52, 1, 0, tip), (.46, .495, .1, brass)]:
        rings = [[sweep(start+(end-start)*j/12, tau*i/48,
                        offset-(.1 if j==0 else 0)) for i in range(48)] for j in range(13)]
        shell = loft(horn, "Swept plate", rings, mat, smooth=True)
        if mat == tip:
            shell.data.materials.append(glint)
            for face in shell.data.polygons:
                if face.index < 12*48 and face.index%48 in (8, 9, 38, 39):
                    face.material_index = 1
    for t, count, size in [(.033, 13, .54), (.568, 9, .4)]:
        for i in range(count):
            a = tau*i/count
            stud = bolt(horn, sweep(t, a), size, steel, 'Z')
            stud.rotation_euler = (0, .97, a)

    # Leave the rear arc open for the sweep of the big horn.
    for degrees, height, lean in [(0, 5.1, .12), (47, 7, .42), (-47, 6.6, .42),
                                  (84, 5.65, .72), (-84, 5.3, .72),
                                  (132, 6.25, .92), (-132, 6.6, .92)]:
        a = radians(degrees)
        z = 25.83 if degrees==0 else 26.62 if abs(degrees)<50 else 25.32
        spike = part(body, "Spike", (8.95*cos(a), 8.95*sin(a), z))
        spike.rotation_euler = (0, lean, a)
        drum(spike, (0, 0, .52), 2.21, 1.62, dark)
        drum(spike, (0, 0, 1.23), 2.09, .68, brass)
        lathe(spike, "Point", (0, 0, 1.46), [(0, 2.05), (.6, 1.82),
              (height*.52, .72), (height+.58, .035)], steel)


def cog(parent, pos, r):
    wheel = part(parent, "Pinion", pos)
    points = [(r*f*cos(tau*i/32), r*f*sin(tau*i/32))
              for i in range(32) for f in [1 if i%4 in (0, 1) else .76]]
    extrude(wheel, points, [(-.65, 1), (.45, 1)], brass, .05)
    drum(wheel, (.47, 0, 0), r*.57, .34, dark, 'X')
    bolt(wheel, (.69, 0, 0), r*.32, rim)


def face(s):
    frame = part(body, "Visor", (11, s*5.2, 22.75))
    frame.scale.z = 1.095
    frame.rotation_euler.z = s*.54
    shape = [(s*y, z) for y, z in [(-6.25, 2.8), (3.6, 5.1), (6.8, 1), (4.3, -3.35),
                                  (1, -4.1), (-3, -3.1), (-6.25, .1)]]
    extrude(frame, shape, [(-4.4, .89), (-2.4, 1.06), (-.5, 1.03), (-.5, .69), (-4.4, .69)], dark, .16, True)
    extrude(frame, shape, [(-1.5, 1.04), (.6, 1.04), (1.05, .98), (1.05, .75),
                            (.6, .7), (-1.5, .7)], steel, .13, True)
    extrude(frame, shape, [(.96, .95), (1.18, .94), (1.18, .85), (.96, .84)], plate, .06, True)
    extrude(frame, shape, [(-3, .88), (-1.17, .88)], black)
    for y, z in [(3.3, 4.2), (5.95, .95), (3.84, -2.91), (-2.63, -2.53)]:
        bolt(frame, (1.17, s*y, z), .29)
    drum(frame, (-.8, s*.48, .12), 2.96, 1.37, brass, 'X')
    drum(frame, (-.26, s*.48, .12), 2.7, .86, black, 'X')
    eye = eyes[s] = part(frame, "Optic", (.14, s*.48, .12))
    lathe(eye, "Iris ring", (0,0,0), [(.39,2.48),(.52,2.44),(.626,2.09),(.44,2.02)], black, 'X', True)
    lathe(eye, "Glass", (0, 0, 0), [(-.3, 2.43), (.25, 2.45), (.54, 2.04), (.87, 1.72)], enamel, 'X')
    drum(eye, (.9, 0, 0), 1.28, .62, red, 'X', .37)
    drum(eye, (1.26, 0, .08), .455, .38, white, 'X')
    drum(eye, (1.16, -.65, .74), .228, .29, white, 'X')
    strap = part(body, "Temple", (4.3, s*10.72, 20.64))
    strap.rotation_euler.z = -.31*s
    loft(strap, "Brow band", [[(x, s*y, z) for x, z in [(-5, -1.6), (4, -1.8),
             (4, 1.3), (-4, 2.4)]] for y in (-1.85, .44)], plate, .19)
    for x in (-3, 2):
        bolt(strap, (x, s*.48, .65), .45, brass, 'Y')
    for x in (-2.4, -.85, .7):
        drum(body, (x, s*10, 16.82), .68, 3.55, brass)
    # Recessed steel apron closes the gaps below the gear train.
    apron = [(12.75*cos(t), s*9.95*sin(t)) for t in (0,.25,.5,.75,1,1.25,1.5)]
    loft(body, "Throat", [[(x,y,z) for x,y in apron+[(0,0)]] for z in (8,14)], black,.12)
    for i in range(3):
        a = s*(i+.5)*.5
        tooth = part(body, "Jaw", (13.2*cos(a), 10.2*sin(a), 8))
        tooth.rotation_euler.z = a
        w = [2.29, 2.51, 2.86][i]
        h = [10.35, 9.14, 10.07][i] + s*.32
        outline = [(-w, 0), (w, 0), (w, 4.43), (.12, h), (-.12, h), (-w, 4.43)]
        loft(tooth, "Tooth", [[(x+(.46 if z==h else 0), y*f, z) for y, z in outline]
               for x, f in [(-2.7, .76), (-.1, 1), (.41, .91)]], jaw[s], .18)
        for z in (1.16, 4.28):
            bolt(tooth, (.44, s*w*.55, z), .51, brass)
        socket = part(body, "Gear case", (10.84*cos(a), 9.34*sin(a), 16.4))
        socket.rotation_euler.z = a
        cog(socket, (0, 0, 0), 2.09)


def shield():
    def fold(y):
        return -13.02+.42*y

    for s in (-1, 1):
        outline = [(0, 8), (6, 8.4), (9, 14), (8.3, 22.6), (6.3, 24.4), (0, 25)]
        bolts = [(1.22, 9.6), (5.25, 9.75), (7.76, 14.2), (7.1, 21.63),
                 (5.48, 23.35), (1.25, 23.66)]
        drips = [(.5+s*(y/9-.5), (z-8)/17, .145, .38) for y, z in bolts]
        panel = worn("Hammered iron", (.59,.194,.055) if s>0 else (.38,.112,.027),
                     metal=.28, wear=.29, scale=3.8, seams=True, stains=drips)
        loft(body, "Folded armour", [[(fold(y)+d, s*y, z) for y, z in outline]
                                      for d in (0, 3.7)], panel, .22)
        for y, z in bolts:
            drum(body, (fold(y)-.1, s*y, z), .91, .37, weld, 'X')
            bolt(body, (fold(y)-.28, s*y, z), .74, steel)

    # The angled central rib runs the full height of the fold.
    loft(body, "Spine", [[(x, y, z) for x, y in [(-12, -1), (-12.82, -.84),
          (-13.57, -.22), (-13.57, .22), (-12.82, .84), (-12, 1)]] for z in (8, 25)], rim, .15)
    for s, y, z, angle, size, mat in [(1, 4.45, 17.7, -.24, 1, shade),
                                     (-1, 4.5, 13.6, .16, .91, plate),
                                     (-1, 3.6, 20.3, -.18, .69, armour)]:
        patch = part(body, "Repair", (fold(y), s*y, z))
        patch.rotation_euler = (angle, 0, -s*.398)
        patch.scale = (1, size, size)
        outline = [(-2.25, -1.88), (1.32, -1.88), (2.4, -.73), (2.4, 2.08), (-2.25, 2.08)]
        extrude(patch, outline, [(-.32, 1), (.18, 1)], mat, .14)
        extrude(patch, outline, [(-.39, 1.05), (-.39, .92), (.1, .92), (.1, 1.05)], weld, .088, True)
        for i in range(5):
            bolt(patch, (-.35, -2.14+i*1.07, 2.05), .29, rim)
        for dy, dz in [(-1.38, -1), (1.42, 1.23)]:
            bolt(patch, (-.37, dy, dz), .43, brass)


def launcher(s):
    pod = pods[s] = part(body, "Launcher", (0, s*12.95, 12))
    arch = [(-2.55, -3), (2.55, -3), (2.55, 1.2), (0, 3.85), (-2.55, 1.2)]
    extrude(pod, arch, [(-5, 1), (5.25, 1), (5.25, .68), (-5, .68)], oxide, .17, True)
    for x in (-4.95, 4.84):
        extrude(pod, arch, [(x, 1.07), (x+1, 1.07), (x+1, .64), (x, .64)], rim, .12, True)
    extrude(pod, arch, [(-5.3, .99), (1, .98)], black)
    extrude(pod, arch, [(-5.54, .86), (-5.2, .86)], armour)
    for z in (-1.1, .2):
        extrude(pod, [(-1.62, z), (1.62, z), (1.62, z+.58), (-1.62, z+.58)],
                [(-5.82, 1), (-5.48, 1)], dark)
    loft(pod, "Enamel", [[(x, s*y, z) for x, z in [(-4.4, -2.35), (5, -2.35), (5, .84),
                      (-4.4, .84)]] for y in (2.49, 2.69)], black, .08)
    for i in range(3):
        loft(pod, "Warning", [[(x+i*2.96, s*y, z) for x, z in [(-4.25, -2.16), (-2.63, -2.16),
             (-1, .66), (-2.62, .66)]] for y in (2.67, 2.76)], gold, .03)
    for x in (-3.5, 3.5):
        bolt(pod, (x, s*2.17, 1.69), .43, steel, 'Y')
    drum(body, (0, s*9.95, 11.3), 2.5, 3.36, black, 'Y')


def bore(parent, pos, side=0):
    lip = part(parent, "Muzzle", pos)
    lip.rotation_euler.z = side*pi/2
    if not side:
        lip.scale = (1.1, 1.17, 1.17)
    lathe(lip, "Sleeve", (0, 0, 0), [(-2, 2.45), (-1.7, 2.57), (.76, 3.08), (1.12, 2.91),
          (1.12, 2.18), (.6, 1.8), (-2, 1.8)], plate, 'X', True)
    lathe(lip, "Bore", (0, 0, 0), [(-1.9, 1.88), (.78, 1.88), (.78, 1.72), (-1.9, 1.72)], black, 'X', True)
    drum(lip, (-1.55, 0, 0), 1.82, .38, black, 'X')
    drum(lip, (-1.96, 0, 0), 2.75, .42, brass, 'X')
    for i in range(6):
        a = tau*i/6
        bolt(lip, (1.12, 2.52*cos(a), 2.52*sin(a)), .24, dark)


def shoulder(s):
    drum(body, (-6.8, s*10.5, 21.5), 3.6, 6, brass, 'Y')
    for i in range(8):
        a = tau*i/8
        drum(body, (-6.8+3.38*cos(a), s*9.98, 21.5+3.38*sin(a)), .4, 3.55, dark, 'Y')
    drum(body, (-6.8, s*11.72, 21.5), 3.77, 1.16, rim, 'Y')
    arm = arms[s] = part(body, "Trunnion", (-6.8, s*14.5, 22.5))
    arm.scale = (1.09, 1.07, 1.19)
    # At game elevation a level muzzle crosses the near eye in profile.
    # Ease down to eye height when facing the camera and the bores clear both eyes.
    driver = arm.driver_add("delta_rotation_euler", 1).driver
    bearing = driver.variables.new()
    bearing.name = "bearing"
    bearing.type = 'TRANSFORMS'
    bearing.targets[0].id = root
    bearing.targets[0].transform_type = 'ROT_Z'
    lower = driver.variables.new()
    lower.name = "lower"
    lower.type = 'SINGLE_PROP'
    lower.targets[0].id = root
    lower.targets[0].data_path = '["lower"]'
    driver.expression = "lower * max(0, -sin(bearing)) ** 14"
    drum(arm, (0, 0, 0), 3.26, 5.1, dark, 'Y')
    drum(arm, (0, s*2.15, 0), 3.4, 1.52, steel, 'Y')
    drum(arm, (0, s*2.9, 0), 2.42, .32, brass, 'Y')
    drum(arm, (0, s*3.05, 0), 1.27, .41, black, 'Y')
    for i in range(6):
        bolt(arm, (2.77*cos(tau*i/6), s*2.94, 2.77*sin(tau*i/6)), .31, dark, 'Y')
    drum(arm, (5, 0, 0), 1.75, 9, dark, 'X')
    for side in (-1, 1):
        z = side*1.6
        drum(arm, (4.1, s*.96, z), .88, 4.9, rim, 'X')
        drum(arm, (6.21, s*.96, z), 1.01, .82, brass, 'X')
        drum(arm, (7.42, s*.96, z), .54, 2.25, steel, 'X')
    drum(arm, (9.45, 0, 0), 2.62, 4.7, dark, 'Y')
    bore(arm, (9.45, s*2.06, 0), s)
    drum(arm, (9.45, s*3.04, 0), 1.85, .35, black, 'Y')
    bolt(arm, (9.45, s*3.23, 0), .94, brass, 'Y')
    gun = guns[s] = part(arm, "Ram", (9.45, 0, 0))
    drum(gun, (7, 0, 0), 1.92, 14, dark, 'X')
    for i in range(4):
        a = i*pi/2
        drum(gun, (7, 1.86*cos(a), 1.86*sin(a)), .48, 12, steel, 'X')
    for x in (3.3, 10.8):
        drum(gun, (x, 0, 0), 2.58, 1.45, rim, 'X')
    bore(gun, (14.55, 0, 0))


TRACK_SCALE = 1.4
HALF = 9.7
RADIUS = 3.22
PITCH = (4*HALF + tau*RADIUS)/18


def track(s):
    bogie = tracks[s] = part(root, "Bogie", (0, s*11.7, 0))
    bogie.scale = (TRACK_SCALE, 1.48, TRACK_SCALE)
    capsule = [(x+2.95*cos(a), 2.95*sin(a)) for x, base in [(HALF, -pi/2), (-HALF, pi/2)]
               for i in range(11) for a in [base+pi*i/10]]
    loft(bogie, "Belt", [[(x, y, z) for x, z in capsule] for y in (-3.72, 3.72)], black, .12)
    for x in (-9.7, -3.24, 3.24, 9.7):
        drum(bogie, (x, s*3.69, 0), 2.81, .74, belt, 'Y')
        drum(bogie, (x, s*4.04, 0), 2.47, .39, oxide, 'Y')
        drum(bogie, (x, s*4.29, 0), 1.8, .3, dark, 'Y')
        drum(bogie, (x, s*4.5, 0), 1.42, .45, rim, 'Y')
        bolt(bogie, (x, s*4.75, 0), .6, dark, 'Y')
    for i in range(18):
        # Repeat the finish every six links for a seamless one-link-per-frame advance.
        shoe = links[s, i] = part(bogie, "Link")
        cleat = loft(shoe, "Cleat", [[(x*w, y, z) for x, y in [(-1, -4), (1, -4), (1, 4), (-1, 4)]]
                            for w, z in [(1.24, -.49), (1.54, .19), (1.53, .54)]],
             [dark, shoe_metal, belt, armour, belt, shoe_metal][i%6], .14)
        for y in (-3.2, 3.2):
            bolt(shoe, (0, y, .555), .32, brass, 'Z')
        bolt(shoe, (0, s*4, .04), .37, brass, 'Y')


def run_links(s, frame):
    """Follow the two straight runs and the semicircles around the end wheels."""
    for i in range(18):
        d = ((i+frame)%18)*PITCH
        a = 0
        if d < 2*HALF:
            x, z = d-HALF, RADIUS
        elif d < 9*PITCH:
            a = (d-2*HALF)/RADIUS
            x, z = HALF+RADIUS*sin(a), RADIUS*cos(a)
        elif d < 9*PITCH+2*HALF:
            a = pi
            x, z = HALF-(d-9*PITCH), -RADIUS
        else:
            a = pi+(d-9*PITCH-2*HALF)/RADIUS
            x, z = -HALF+RADIUS*sin(a), RADIUS*cos(a)
        shoe = links[s, i]
        shoe.location = (x, 0, z)
        shoe.rotation_euler.y = a


def build():
    global root, body, tracks, arms, guns, eyes, links, hull, pods
    materials()
    root = part(None, "Chassis")
    root.scale = (1/16,)*3
    root["lower"] = 0.0
    tracks, arms, guns, eyes, links, pods = {}, {}, {}, {}, {}, {}
    hull = part(root, "Suspension", (0, 0, 12))
    body = part(hull, "Hull", (0, 0, -8))
    drum(root, (0, 0, 5.45), 3.75, 23, dark, 'Y')
    # A full-length armoured belly between the track runs.
    belly = [(-12, 10.65), (-10.2, 5), (-6, 3.2), (7, 3.2), (12, 6), (13, 10.65)]
    loft(root, "Keel", [[(x, y, z) for x, z in belly] for y in (-5.92, 5.92)], dark, .63)
    # Ribbed transmission fills the wedge exposed when the upper hull rears.
    for y in (-4.55, -2.27, 0, 2.27, 4.55):
        drum(root, (6.1, y, 10.37), 1.38, 12.4, belt, 'X')
    drum(root, (0, 0, 11.6), 5.72, 8.18, dark)
    # The ribbed lower half of the transmission swings up with the jaw.
    for x, radius in [(-2, 1.5), (1, 1.85), (4, 2.12), (7, 2.3), (10, 1.8)]:
        drum(body, (x, 0, 7.9), radius, 9.05, dark, 'Y')
        for side in (-1, 1):
            drum(body, (x, side*4.45, 7.9), radius*.71, .45, belt, 'Y')
    drum(body, (0, 0, 12), 10.28, 9.3, black)
    drum(body, (0, 0, 15.56), 9.68, 6.2, dark)
    drum(body, (0, 0, 8.79), 10.79, 2.23, dark)
    crown()
    shield()
    for s in (-1, 1):
        track(s)
        face(s)
        launcher(s)
        shoulder(s)
    return root


# Lift, fore/aft offset, pitch, squash, track angle, upper arm, barrel, stroke.
ATTACK = [
    (.47, .56, 3, .77, 0, 151, 0, 0),
    (0, 0, -23, 1, 0, -5, -50, .94),
    (3.14, -.9, 9, .92, -3.6, -51, -6.5, 1.16),
    (1.78, -.17, 5, .96, -2, -52, -7.5, 1.1),
    (.52, 0, -2, 1.01, 0, 127, 0, 0),
]


def pose(row_name, phase):
    idle = row_name == "idle"
    walk = row_name == "walk"
    t = phase*tau
    breath = sin(t) if idle else 0
    sway = sin(t) if walk else 0
    scan = [0, 0, 1, 1, .3, 0, -.35, 0][round(phase*8)] if idle else 0
    rise = .1*breath + (1.32-1.15*cos(2*t) if walk else 0)
    pitch = -1.1*breath + (1.9*sin(2*t) if walk else 0)
    roll = -1.75*sway + (.75*(1-cos(t)) if idle else 0)
    shift, squash, rock = 0, 1+.025*breath, 0
    joint, aim, stroke = 118, 0, 0
    if row_name == "attack":
        rise, shift, pitch, squash, rock, joint, aim, stroke = ATTACK[round(phase*5)]
    root["lower"] = radians(10) if stroke and pitch > 0 else 0.0
    root.update_tag()
    windup = row_name == "attack" and phase == .2
    if windup:
        # Rotate around the back of the turntable instead of its centre.
        hinge = 11.6
        rise = -hinge*sin(radians(pitch))
        shift = hinge*(cos(radians(pitch))-1)
    hull.location = (shift, 0, 10.63+rise)
    hull.rotation_euler = (radians(roll), radians(pitch), radians(5.5*scan))
    hull.scale = (1.115, 1.225, .925*squash)
    for s in (-1, 1):
        # The low launchers stay cradled on the transmission during the rear-up.
        pods[s].location.z = 8.6 if windup else 12
        pods[s].rotation_euler.y = radians(21 if windup else 0)
        run_links(s, round(phase*6) if walk else 0)
        tilt = radians(rock + s*3.8*sway)
        tracks[s].rotation_euler.y = tilt
        # Project the actual cleat soles onto world Z. The rear link remains
        # planted even as the front of each track kicks up on the hit.
        low = min(link.location.z*cos(tilt) - link.location.x*sin(tilt)
                  - .54*cos(link.rotation_euler.y+tilt)
                  - 1.53*abs(sin(link.rotation_euler.y+tilt))
                  for link in (links[s, i] for i in range(18)))
        tracks[s].location.z = -TRACK_SCALE*low
        arm = arms[s]
        arm.rotation_euler.y = radians(joint+4*s*sway+16*scan*(s==1))
        gun = guns[s]
        gun.rotation_euler = (0, radians(aim-pitch-joint), s*radians(7))
        # Stow the telescoping cylinder inside the elbow casing.
        gun.scale = (stroke, 1, 1) if stroke else (.04, .52, .52)
        eyes[s].scale.z = .1 if idle and phase == .625 else 1.115
        eyes[s].location.y = s*.48+.42*scan
