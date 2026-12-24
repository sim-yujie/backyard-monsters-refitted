"""Vorg. Model coordinates are in tenths of a scene unit, close to native pixels."""

from math import cos, sin, tau, radians
import bpy
from mathutils import Vector as V
import paint


def link(label, parent=None, pos=(0, 0, 0), data=None):
    obj = bpy.data.objects.new(label, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    obj.location = pos
    return obj


def sweep(parent, mat, points, width=(0, 1, 0), n=12, smooth=0, grooves=0, axial=False):
    """Successive elliptical sections along a spine, with a shared transverse axis."""
    path = [V(p[:3]) for p in points]
    verts, faces = [], []
    for i, (p, row) in enumerate(zip(path, points)):
        tangent = (path[min(i+1, len(path)-1)] - path[max(i-1, 0)]).normalized()
        if axial:
            tangent = V((1, 0, 0))
        v = tangent.cross(V(width)).normalized()
        u = v.cross(tangent)
        for j in range(n):
            a = tau*j/n
            radius = 1 + grooves*cos(4*a+.3*i)
            verts.append(p + radius*(u*(row[3]*cos(a)) + v*(row[-1]*sin(a))))
            if i:
                k = i*n+j
                m = i*n+(j+1)%n
                faces.append((k-n, m-n, m, k))
    faces += [tuple(reversed(range(n))), tuple(range(len(verts)-n, len(verts)))]
    mesh = bpy.data.meshes.new(mat.name)
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(mat)
    mesh.polygons.foreach_set("use_smooth", [True]*len(faces))
    obj = link(mat.name, parent, data=mesh)
    if smooth:
        sub = obj.modifiers.new("Soft edges", "SUBSURF")
        sub.levels = sub.render_levels = smooth
    return obj


def rgb(value):
    return tuple(((x/255+.055)/1.055)**2.4 for x in bytes.fromhex(value))


def wash(label, light, middle, shadow, crease=.72):
    return paint.skin(label, rgb(light), rgb(middle), rgb(shadow),
                      crease=crease, mottling=.09)


def plumage():
    """Small raised cells with an amethyst wash at the roots of both wing pairs."""
    mat = wash("Membrane", "916ae7", "5732ae", "2e1361", .45)
    tree = mat.node_tree
    node, mix = paint._brushes(tree)
    point = node("TexCoord", {}, "Object")
    uv = node("VectorMath", {0:point, 1:(1.18, .93, 1.15)}, operation="MULTIPLY")
    dist = node("TexVoronoi", {"Vector":uv, "Scale":1.58, "Randomness":.48}, "Distance")
    bead = node("MapRange", {"Value":dist, "From Min":.28, "From Max":.63,
                             "To Min":1.16, "To Max":.41}, interpolation_type="SMOOTHSTEP")
    along = node("SeparateXYZ", {0:point}, "Y")
    fade = node("MapRange", {"Value":along, "From Min":0, "From Max":20,
                             "To Min":.39, "To Max":1.19})
    dye = node("Math", {0:fade, 1:bead}, operation="MULTIPLY")
    shader = tree.nodes["Principled BSDF"]
    for key in ("Emission Color", "Base Color"):
        dest = shader.inputs[key]
        tree.links.new(mix(dest.links[0].from_socket, dye, 1, "MULTIPLY"), dest)
    # Across each section, the high lip follows the camber and the curled point.
    edge = node("Attribute", {}, "Fac", attribute_name="lip")
    dest = shader.inputs["Emission Color"]
    tree.links.new(mix(dest.links[0].from_socket, (*rgb("be9bff"), 1), edge), dest)
    bump = node("Bump", {"Height":bead, "Distance":.012, "Strength":.46})
    tree.links.new(bump, shader.inputs["Normal"])
    return mat


def palette():
    global gold, steel, scale, ivory, shell, black, wing, eye, patina, socket, ridge
    gold = wash("Crown", "fdf987", "b09f22", "33260a")
    scale = wash("Scutes", "c4b84c", "79702d", "372916")
    steel = wash("Quill", "d6eef9", "3a4b70", "0c0b18")
    shell = wash("Mask", "75949d", "26303d", "172329")
    ridge = wash("Boss", "c6e3e1", "6a8184", "283139")
    black = wash("Tarsus", "404052", "111124", "11101c")
    patina = wash("Malachite", "a7fbd7", "1b7055", "122d2e")
    ivory = wash("Ivory", "fff5d6", "c99573", "634538", .57)
    socket = wash("Recess", "393c3a", "1b1a20", "0d0c15")
    eye = wash("Pearl", "ffffff", "fffff9", "fdfbda", .09)
    eye.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 1.55
    for mat in (steel, shell, ridge, black, patina, gold, ivory, scale):
        bsdf = mat.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Roughness"].default_value = .62
        bsdf.inputs["Specular IOR Level"].default_value = .23 if mat in (shell, black, patina) else .13
        # A broken highlight on convex, key-facing planes.
        for node in mat.node_tree.nodes:
            if node.type == "MAP_RANGE" and abs(node.inputs["From Min"].default_value-.48)<.01:
                node.inputs["From Min"].default_value = .72
    # Dark roots separate neighbouring quills. Catch the sky on their upturned tips.
    for mat in (gold, steel):
        tree = mat.node_tree
        node, mix = paint._brushes(tree)
        v = node("SeparateXYZ", {0:node("TexCoord", {}, "Generated")}, "Z")
        edge = node("MapRange", {"Value":v, "From Min":.68, "From Max":.96,
                                 "To Max":.88}, interpolation_type="SMOOTHSTEP")
        tint = rgb("f8e955" if mat == gold else "afd5f2")
        slot = tree.nodes["Principled BSDF"].inputs["Emission Color"]
        tree.links.new(mix(slot.links[0].from_socket, (*tint, 1), edge), slot)
    wing = plumage()


def boss(parent, mat, p, radii):
    rings = [(p[0]+radii[0]*sin(t), p[1], p[2], radii[1]*cos(t), radii[2]*cos(t))
             for t in (-1.5, -1.1, -.65, 0, .65, 1.1, 1.5)]
    return sweep(parent, mat, rings, smooth=1, axial=True)


def mask():
    # A domed helm, overhanging brow and flared cheek guards.
    sweep(head, shell, [(-3.5, 0, 0, 3.7), (-1, 0, 0, 5.8, 5.3), (2, 0, .3, 5.65, 5.2),
                      (3.7, 0, -.4, 4.5, 4.3), (4, 0, -2, 2.7, 2)], smooth=2, axial=True)
    sweep(head, shell, [(-2, 0, 2, 4, 2.1), (1, 0, 3, 6.3, 2.9), (3.5, 0, 3, 5.9, 2.1),
                      (4.5, 0, 2.5, 4.8, 1.1), (4.7, 0, 2.3, 2, .8)], smooth=2, axial=True)
    sweep(head, shell, [(3, 0, -.2, 1.8, 1.9), (4.5, 0, -.9, 2.05, 2.45),
                      (5.6, 0, -1.2, 1.65, 1.7), (5.9, 0, -2.6, .27, .42)], smooth=2, axial=True)
    for s in (-1, 1):
        for j in range(3):
            boss(head, ridge, (4.57-.135*j*j, s*(.77+1.48*j), 2.47+j*.31),
                 (.58, .84-.06*j, 1.03-.09*j))
        boss(head, socket, (5.61, .55*s, -1.36), (.34, .33, .57))
        cheek = link("Orbit", head, (3.38, 2.95*s, .05))
        cheek.rotation_euler.z = radians(27*s)
        boss(cheek, shell, (0, 0, -.35), (1.62, 2.73, 2.64))
        boss(cheek, socket, (.58, 0, .05), (1.32, 2.01, 2.06))
        boss(cheek, shell, (1.12, 0, .05), (.87, 1.65, 1.74))
        eyes.append(boss(cheek, eye, (1.36, 0, .05), (.94, 1.24, 1.39)))
        sweep(head, shell, [(1, 3.3*s, 3.3, 1.3), (1.4, 3.7*s, 4.7, 1.45),
                          (1.7, 4*s, 5.1, 1.2)], smooth=1)
        sweep(head, ivory, [(1.2, 3.5*s, 4.1, 1), (1.6, 3.95*s, 5, 1.22),
                          (2.4, 4.5*s, 6, 1), (3.34, 5.37*s, 6.8, .46),
                          (4.45, 6*s, 7.48, .025)], smooth=1, grooves=.07)
        # Cheek whisker, two broad fangs and a slim inner barb on each side.
        for x, y, z, u, v, h, r in [
            (2, 4.65, -.78, 4.6, 8, -2.8, .86),
            (2.5, 3.85, -2, 5.5, 7.45, -5.05, .94),
            (2.96, 2.55, -2.84, 6.55, 5.7, -6.38, 1.13),
            (3.18, 1.06, -3.26, 5.45, 1.85, -7.56, .74)
        ]:
            start, end = V((x, s*y, z)), V((u, s*v, h))
            boss(head, shell, start, (1.26*r, 1.32*r, 1.4*r))
            sweep(head, ivory, [(*start, r*.88), (*start.lerp(end, .22), r),
                              (*(start.lerp(end, .53)+V((.19, s*.18, .28))), .76*r),
                              (*end, .025)], smooth=1, grooves=.05)
    # Turn the mask gently out of profile, strongest on the retreating quarters.
    follow_turn(head, 'rotation_euler', 2, "-cos(yaw)*(.20+.53*max(0, sin(yaw)))")


def follow_turn(obj, prop, axis, expression):
    driver = obj.driver_add(prop, axis).driver
    var = driver.variables.new()
    var.name, var.type = "yaw", "TRANSFORMS"
    target = var.targets[0]
    target.id, target.transform_type = root, "ROT_Z"
    driver.expression = expression
    return driver


def armour():
    sweep(body, scale, [(-10, 0, -1.6, 1), (-8, 0, -.8, 5.3, 4.9), (-4, 0, 0, 6.5, 5.8),
                      (2, 0, 1, 6.5, 6.6), (7, 0, .6, 5, 5), (10, 0, 0, 2)], smooth=2)
    # Imbricated rows wrapping the abdomen, terminating in a pointed tail.
    for j in range(5):
        x = 6-3.12*j
        for i in range(-4, 5):
            t = i*.53
            r = 1-(.057 if j < 2 else .018)*(j-2)**2
            plate = link("Flank", body, (x+.55*(i%2), 5.92*r*sin(t), 5.55*r*cos(t)+1-.5*j))
            plate.rotation_euler.x = -t
            sweep(plate, scale,
                  [(1.8, 0, -.85, 1.3, .65), (.45, 0, 0, 2.12, 1.23),
                   (-1, 0, 0, 1.94, 1.17), (-2.45, 0, .3, 1.25, .74),
                   (-3.55, 0, .63, .1, .1)], smooth=1, grooves=.06)
    for j in range(3):
        for i in range(-1, 2):
            y = i*(2.55-.4*j)
            z = 2.3-2.3*j-1.05*abs(i)
            sweep(body, gold if j == 0 or i == 0 else scale,
                  [(-7, y, z, 1.7), (-8.9+.8*abs(i), y, z, 2.15, 1.9), (-10+1.1*abs(i), y, z-.27, 1.65, 1.5),
                   (-10.6+.72*abs(i)+.32*j, y, z-1.24, .12)], smooth=1, grooves=.11)
    # Shoulder to rump. Each station carries one median plate and a fan of quills.
    for j, (x, z, reach, top) in enumerate([
        (7.2, 3.8, 2, 9.4), (4.7, 4.8, 3, 12.6), (2, 5, 4, 14.8),
        (-.8, 4.6, 4.8, 14.6), (-3.6, 3.6, 5, 12.1),
        (-6, 2.7, 5, 8.3), (-8, 1.3, 4.4, 5.2)
    ]):
        tuft = link("Crest", body, (x, 0, z))
        mane.append((tuft, j))
        h = top-z
        r = (1.55, 1.93, 2.28, 2.18, 1.97, 1.75, 1.49)[j]
        sweep(tuft, gold, [(.6, 0, -1.4, r*.7), (0, 0, .9, r, 1.9),
                           (-.32*reach, 0, .53*h, r, 1.6),
                           (-.74*reach, 0, .76*h, r*.51, .81),
                           (-reach, 0, h, .03)], smooth=1, grooves=.12)
        for s in (-1, 1):
            for k in range(3 if j < 5 else 2):
                phase = 4.6*j+2.4*k+.55*s
                base = V((.65*sin(phase), s*(1.95+1.32*k), -1.18-.86*k))
                tip = V((-reach+.9-1.43*k+1.4*cos(phase),
                         s*(3.48+2.73*k+1.17*sin(phase)+.24*max(0, j-3)),
                         h-1.0-1.22*k+1.27*cos(phase*1.6) + (1.3 if j == 1 else 0)))
                # Keep the short quills supple without folding the tip back on itself.
                bend = V((1.13*cos(phase), -.76*s, .85))*min(1, (tip-base).length/10)
                sweep(tuft, steel, [(*base, .78),
                                    (*base.lerp(tip, .25), 1.03),
                                    (*(base.lerp(tip, .49)+bend), .84),
                                    (*(base.lerp(tip, .69)-.38*bend), .56),
                                    (*(base.lerp(tip, .85)-.49*bend), .33),
                                    (*tip, .02)], smooth=1)


def build():
    global root, body, head, wings, legs, eyes, mane
    palette()
    root = link("Vorg")
    root.scale = (.1,)*3
    body = link("Thorax", root)
    neck = link("Neck", body, (9, 0, 0))
    follow_turn(neck, 'rotation_euler', 1, ".34*max(0, sin(yaw))**3")
    head = link("Head", neck, (0, 0, -.5))
    wings, legs, eyes, mane = [], [], [], []
    mask()
    armour()
    for s in (-1, 1):
        for back in (False, True):
            make_wing(s, back)
            limb(s, back)
    return root


def make_wing(s, back):
    w = link('Hinge', body, (5.7-2.35*back, 5.66*s, 1.55-1.42*back))
    wings.append((w, s, back))
    # Open the fan on the turn so the near blades don't vanish edge-on.
    fan = link("Fan", w)
    follow_turn(fan, 'rotation_euler', 0, f".085+.14*sin(yaw)+{s}*.16*sin(2*yaw)")
    flare = f"-.64*max(0, {s}*cos(yaw))*max(0, -sin(yaw))"
    if back:
        flare += f"-.98*max(0, {-s}*cos(yaw))*max(0, sin(yaw))**2"
    # At impact show the swept pair from end-on, keeping the side view narrow.
    driver = follow_turn(fan, 'rotation_euler', 2, flare+"-2.2*max(0, stretch-1.06)*sin(yaw)**6")
    stretch = driver.variables.new()
    stretch.name = "stretch"
    stretch.targets[0].id = body
    stretch.targets[0].data_path = "scale[0]"
    follow_turn(fan, 'scale', 1, "1-.21*cos(yaw)**2")
    boss(body, scale, w.location, (1.7, 1.41, 1.5))
    n = 16
    blade = sweep(fan, wing, [
        (0, -.65, 0, .64, .33), (0, 1, 0, 1.13, .5),
        (.47, 6, .59, 2.08, .79), (.36, 11, .71, 2.38, .84),
        (0, 16, -.32, 2.19, .68), (-.3, 21, -.21, 1.47, .51),
        (-.43, 25, .92, .47, .22), (-.44, 25.6, 1.3, .06, .06)
    ], (1, 0, -3.5), n=n, smooth=2)
    lip = blade.data.attributes.new("lip", "FLOAT", "POINT")
    for i, value in enumerate(lip.data):
        value.value = .61*max(0, -cos(tau*i/n))**12


def limb(s, back):
    l = link("Leg", root)
    thigh, shin, toe = [link(label, l) for label in ("Coxa", "Tibia", "Claw")]
    legs.append((l, s, back, thigh, shin, toe))
    boss(l, black, (0, 0, 0), (1.52, 1.56, 1.5))
    sweep(thigh, black, [(0, 0, 0, 1.1), (0, 0, .15, 1.26), (0, 0, .35, .93),
                       (0, 0, .76, .84), (0, 0, 1, 1.06)], smooth=1)
    boss(shin, patina, (0, 0, 0), (1.53, 1.53, 1.52))
    for t in (-.81, .81):
        sweep(shin, black, [(0, 0, t-.24, 1.04), (0, 0, t-.16, 1.49),
                           (0, 0, t+.16, 1.49), (0, 0, t+.24, 1.04)], smooth=1)
    sweep(shin, black, [(0, 0, .55, 1.03), (0, 0, 1.6, .86), (.22, 0, 4.6, .75),
                      (0, 0, 5.7, 1.02), (0, 0, 6, .8)], smooth=1)
    boss(toe, black, (0, 0, .08), (1.14, 1.23, .99))
    sweep(toe, black, [(-.94, 0, .4, .46), (-.4, 0, 0, 1.28, 1.04), (.62, 0, -.05, 1.24, .99),
                     (1.4, 0, .04, .85, .81), (2.56, -.55*s, -.18, .5, .45),
                     (3.24, -1.24*s, -.86, .04)], smooth=1, grooves=.09)


# Forward translation, lift, pitch, longitudinal stretch, fore and aft flap.
FLIGHT = [
    (0, 14.9, 4, 1, 27, 4),
    (0, 15.25, 5, 1, 9, -10),
    (0, 15.1, 4, 1, -13, -35),
]
STRIKE = [
    (-.65, 15.6, 3, .95, 10, -12),
    (-1.2, 14, 26, .95, 42, 11),
    (-.35, 15.6, -2, 1.22, 1, -16),
    (2, 14.5, -6, 1.06, 13, -11),
    (.25, 14, -3, 1, 9, -13),
]


def pose(row_name, phase):
    grounded = row_name == "perch"
    attack = round(phase*5) if row_name == "attack" else -1
    breath = sin(phase*tau)
    flick = (0, 0, 0, 0, 0, 1, .35, 0)[round(phase*8)%8]
    if grounded:
        params = (breath*.45, 14+.65*breath, 5+2*breath, 1, 23+9*flick, 4-5*flick)
    elif attack >= 0:
        params = STRIKE[attack]
    else:
        params = FLIGHT[round(phase*3)]
    x, z, pitch, stretch, lift, trail = params
    body.location = (x, 0, z)
    body.rotation_euler.y = -radians(pitch)
    body.scale = (stretch, 1, 1)
    head.scale.x = 1/stretch if attack == 2 else 1
    head.location.z = -2 if attack == 1 else -.5
    head.rotation_euler.y = radians(.5*pitch+2+5*breath*grounded+(13 if attack == 1 else 0))
    head.rotation_euler.x = radians(grounded*7*sin(phase*tau+.35))
    for pearl in eyes:
        pearl.scale.z = .075 if grounded and phase==.5 else 1
    for tuft, j in mane:
        ripple = 6*sin(tau*phase-.57*j) if grounded else 0
        tuft.rotation_euler.y = radians(ripple + ([6, 13, -7, -5, 1][attack] if attack>=0 else 0))
    for w, s, back in wings:
        sweep_angle = 59 if back else 65
        span = .96 if attack in (1, 3) else 1
        if grounded:
            sweep_angle -= 3*flick
            span -= .05*flick
        elif attack == 2:
            sweep_angle += 6
            span = .85  # Compensate for the thorax stretching at impact.
        elif lift < 0:
            sweep_angle -= 4
            span = .98
        w.scale.y = s*span
        w.rotation_euler = (s*radians(trail if back else lift), 0, s*radians(sweep_angle))
    # Both leg segments aim down their local Z. Only the shaft stretches.
    for l, s, back, thigh, shin, toe in legs:
        hip = V((-5 if back else 6.1, 4.35*s, -2.45))
        l.location = body.location + body.rotation_euler.to_matrix() @ V((hip.x*stretch, hip.y, hip.z))
        knee = V((-5.6 if back else 7.4, s*(8.8 if back else 10), 6.55))-l.location
        ankle = V((-5.55 if back else 9.25, s*(9.1 if back else 10.1), .94))-l.location
        if attack>=0:
            # Position each joint in stage space to let the legs fold and extend.
            targets = [
                ((6, 11, 9), (10, 10, 4), (-6, 9, 9), (-5, 9, 3.3)),
                ((8.2, 11, 12.6), (10, 6.5, 8), (-3, 7, 3), (.5, 6, -3.6)),
                ((14.5, 10.65, 7.25), (20.15, 8.7, 7.15), (-11, 9.7, 8.7), (-16.5, 9, 3)),
                ((13, 11.4, 7.2), (18.6, 10, 5), (-10, 9, 7), (-15, 9, 1)),
                ((7, 10, 5), (9, 10, 0), (-5, 9, 5), (-5, 9, -1)),
            ]
            k, a = targets[attack][2*back:2*back+2]
            knee = V((k[0], s*k[1], k[2]))-l.location
            ankle = V((a[0], s*a[1], a[2]))-l.location
        elif not grounded:
            knee.x += .42*breath
            ankle.x += .76*breath
            ankle.z += .45*breath
        toe.rotation_euler.y = radians([0, 34, 23, 33, 4][attack] if attack>=0 else 0)
        toe.rotation_euler.z = -s*radians(22 if not back else 8)
        toe.scale = (1.14, 1.27, 1.25) if not back and attack in (1, 2, 3) else (1, 1, 1)
        shin.location = knee
        toe.location = ankle
        for part, delta, rest in [(thigh, knee, 1), (shin, ankle-knee, 6)]:
            part.scale.z = delta.length/rest
            part.rotation_euler = delta.to_track_quat('Z', 'Y').to_euler()
