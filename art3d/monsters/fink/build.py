"""Fink. Coordinates in native battle pixels, z up."""
from math import cos, sin, pi, tau, radians
from itertools import product
import bpy
from mathutils import Vector as V
import sculpt
import shell


def empty(name, parent=None, xyz=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = xyz
    return obj


def build():
    global root, body, head, parts, features, last_blink
    root = empty('Fink')
    body = empty('Mantle',root)
    head = empty('Mask',root)
    # The parent heading is set by the sheet renderer after each row pose.
    bpy.app.handlers.render_pre.append(set_view)
    sculpt.palette()
    parts = sculpt.Part(root)
    features = sculpt.Part(head)
    shell.carapace(sculpt.Part(body))
    sculpt.face(features)
    last_blink = 0
    pose('idle', 0)
    return root


def mount(point):
    return body.location + body.rotation_euler.to_matrix() @ V(point)


def legs(walk, brace, yaw, attack):
    for s,i in product((-1,1), range(3)):
        x,y = [(7.9,10.54),(-2.55,15.14),(-12.25,8.47)][i]
        cycle = walk + pi*i + (pi if s<0 else 0) if walk is not None else 0
        stride = 2.9*cos(cycle) if walk is not None else 0
        up = 2.15*max(0,-sin(cycle)) if walk is not None else 0
        # Fan the far claws beyond the shell in profile.
        far = max(0,s*cos(yaw))**5
        near = max(0,-s*cos(yaw))**4
        dx = [4.2*far,0,-3.46*far+1.54*near][i]
        if i == 0:
            dx -= .98*far*max(0,stride)
        if i == 2:
            dx -= .98*far*min(0,stride)
        if i == 0:
            y += 1.22+1.19*far
            if attack in (2,3):
                dx = -3.82
        # Open the fan in three-quarter views. The rear talon curls up
        # behind the middle foot as its knuckle clears the far rim.
        front = max(0, -sin(yaw))
        fan = min(1, max(0, -s*cos(yaw))*front*2.48)
        away = min(1, max(0, s*cos(yaw))*front*2.48)
        spread = fan if attack not in (2,3) else fan*.41
        x += [-1.63, 1.26, -2.26][i]*spread
        y += [1.32, .42, -.96][i]*spread
        x -= [3.1, 3.56, .88][i]*away
        y += [.72, 1.23, 1.93][i]*away
        lift = [0, 2.01, 4.37][i]*fan + [.1, 3.86, .57][i]*away
        toe = V((x+dx+stride+brace,s*y,.04+up+lift))
        d = V((x+1,s*y,0)).normalized()
        hip = mount((-1+8.85*d.x, 8.85*d.y, -.04))
        ankle = toe-d*(2.44+.12*i)+V((0,0,2.61-.33*i))
        knee = hip.lerp(ankle,.71)+d*.81
        knee.z = max(ankle.z+.54,5.13+.41*up+.25*(hip.z-6))
        knee += V((-.24+i*.15,s*.42,.29*i))
        sculpt.greave(parts,s,i,hip,knee,ankle,toe,d)


def arms(bob, swing, attack, yaw):
    # The outer pair folds up from the sides of the shell on the wind-up.
    def raised(x, depth, z):
        return V((x*cos(yaw)+depth*sin(yaw), depth*cos(yaw)-x*sin(yaw), z))

    for s,i in product((-1,1), range(2)):
        y = s*(2.16+3.66*i)
        anchor = mount((5.24,y*.88,-.37))
        if attack == 1 and i:
            anchor = raised(s*5.68-1.4*cos(yaw), 1.34-1.4*sin(yaw), 8.78+1.15*s*cos(yaw))
            elbow = raised(s*8.61, .4, 10.48)
            joint = raised(s*9.52, .1, 16.36)
            points = [raised(s*x, depth, z) for x,depth,z in
                      [(11.12,-.38,16.51),(13.42,-.93,15.5),(15.32,-1.48,13.18),(16.64,-1.64,10.16)]]
            front = max(0,-sin(yaw))
            joint.z -= 2*front
            for point in points:
                point.z -= 2*front
        elif attack == 1:
            elbow = V((8.8,y,3.18+bob*.31))
            joint = V((9.8,3.92*s,12.56))
            points = [V((x,s*lat,z)) for x,lat,z in
                      [(11.18,5.47,12.12),(12.62,6.18,9.32),(13.2,5.77,5.9),(13.02,3.48,2.14)]]
        elif attack in (2,3):
            reach = attack-2
            elbow = V((7.38-i*.9,y+s*i*.28,2.52))
            joint = V((8.02+.79*reach-i*.65,s*(4.96+i*1.9),9.45-2.84*i-.55*reach))
            points = [joint+V((x,s*lat,z)) for x,lat,z in
                      [(1.71,.34,-.07),(4.17,.12,-.86),(6.92,-.67,-3.1),(8.58,-2.32,-7.74)]]
            if i:
                points[-1].z += 1.99
        else:
            # Stagger each pair. Fan out only the far blades on the turn.
            far = max(0,s*cos(yaw))*max(0,-sin(yaw))
            fan = far*(.82 if i else -.93)
            elbow = V((10.7-i*2.5+1.46*fan,s*(3.3+3.2*i),3.59+bob*.31))
            joint = V((10.3-i*2.3+swing+1.46*fan+.48, s*(1.31+3.35*i+(3.15-1.6*i)*far),
                       14.03-1.9*i+bob+s*swing))
            arc = ([(11.7,1.01,14.1),(14.23,.84,10.34),(15.39,1.05,5.7),(14.74,2.14,2.6)]
                   if not i else
                   [(9.1,5.3,12.4),(10.9,6.5,9.3),(11.7,7,5.2),(11.2,6.9,2.7)])
            points = []
            for j,(x,lat,z) in enumerate(arc):
                spread = far*(5.62,7.5,9.07,8.43)[j]*(1-.45*i)
                reach = (.57+.19*j) + .55*abs(cos(yaw))
                points.append(V((x+swing+reach+(1.82+.55*j)*fan,
                                 s*(lat+spread+1.15*i*abs(cos(yaw))), z+bob)))
            # Let the rear blade follow in depth. Separate the two wrists.
            near = max(0,-s*cos(yaw))*max(0,-sin(yaw))
            joint.y += s*(.68-1.33*i*near)
            elbow.y -= s*1.67*i
            elbow.y += s*near*1.23
            for j, point in enumerate(points):
                point.y -= s*i*(near*5.28+far*3.31)
                point.y += s*near*(.84-j*.11)-s*far*(.94+.47*j)
                point.z += .53*i
        points[-1].z = max(.32,points[-1].z)
        bicep = anchor.lerp(elbow,.5)+V((.36,s*.71,-.32))
        if attack == 1 and i:
            bicep += raised(s*.34,0,.22)

        def inward(tangent):
            if attack == 1 and i:
                local = tangent.x*cos(yaw)-tangent.y*sin(yaw)
                return raised(tangent.z*s, -.38, -s*local)
            return V((tangent.z*.38, -1.65*s, -tangent.x*.64))
        sculpt.sickle(parts, s, i, anchor, bicep, elbow, joint, points, inward)


def pose(row_name, phase):
    global current
    current = row_name, phase
    set_view(None)


def set_view(scene):
    if scene is not None:
        scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (.86,.81,.73,1)
        for light in bpy.data.lights:
            if light.name == "rim":
                light.color = (1,.94,.82)
    row_name, phase = current
    yaw = root.parent.rotation_euler.z if root.parent else 0
    # Ease the sweeping arc through the rear headings on the two extended poses.
    offset = .11*max(0,sin(yaw))**2
    if row_name == 'attack' and round(phase*5) in (2,3):
        offset = .19*max(0,sin(yaw))**2 + .105*sin(2*yaw)*max(0,sin(yaw))
    root.rotation_euler.z = offset
    yaw += offset
    # Keep a clear profile, then turn the cheek toward the rear approaches.
    head.rotation_euler.z = -.27*cos(yaw) - .73*sin(2*yaw)*max(0,sin(yaw))**2
    head.scale = (.92,.84,.91)

    # The painting lets the face lead the turn into and out of the back view.
    rear = max(0,sin(yaw))
    lean = 3.3*rear*cos(yaw)**2
    look = 2.1*rear**3
    wave = tau*phase
    walk, attack = None, None
    rise = drift = brace = blink = roll = 0
    tilt, nod = 6, 4
    torso = 0
    if row_name == 'walk':
        walk = wave
        drift = .48*sin(wave)
        rise = .43*cos(2*wave)
        bob, swing = .76*cos(2*wave+.5), .55*cos(wave)
        target = (5.14+lean+1.26*cos(wave),1.38*sin(wave)+look,20.77-1.24*sin(yaw)+rise+.49*sin(wave))
        roll = 6*sin(wave)
        nod += 4*cos(2*wave)
    elif row_name == 'attack':
        attack = round(phase*5)
        # Torso travel and pitch, independent neck reach, jaw angle, blades and stance.
        torso,rise,tilt,x,z,nod,bob,swing,brace = [
            (-.45,-1.1,17,4.36,16.99,2,-1.1,.15,0),
            (-1,.78,-9,-.94,23.3,-27,1.7,.18,-.58),
            (-1.74,-1.21,16,11.25,14.64,-3,0,0,.28),
            (-1.31,-1.44,17,13.72,13.1,-3,0,0,.66),
            (.28,-.26,14,3.89,19.64,-3,-.6,.28,.14)
        ][attack]
        if attack == 1:
            z += 1.35*rear-.64*max(0,-sin(yaw))
        if attack in (2,3):
            # Lead the stroke with the muzzle. Keep a little room for the tongue curl.
            head.scale = (.89,1,.91)
            head.rotation_euler.z *= .62
            x += .86*sin(yaw)**2 - .44*max(0,-cos(yaw))**4
        target = (x,0,z)
        if attack in (2,3):
            lift = (3.84 if attack == 2 else .74)*max(0,-sin(yaw))**5
            target = (x, -2.78*sin(2*yaw)+look, z-1.24*sin(yaw)+lift)
    else:
        # Inhale, tilt to listen, blink, and taste the air.
        rise = .5*sin(wave)
        drift = .43*(1-cos(wave))
        perk = max(0,-sin(wave))**3
        bob, swing = .62*sin(wave)+.58*perk, .43*sin(wave)
        target = (4.94+lean+.82*sin(wave),1.43*drift-1.16*perk+look,20.46-1.44*sin(yaw)+rise*2.06+.56*perk)
        roll = 9*drift-12*perk
        nod -= 9*perk
        blink = max(0,cos(wave-pi))**12
    body.location = (torso,drift,5.42+rise+.32*max(0,-sin(yaw)))
    body.rotation_euler = (radians(-drift*4+5*cos(yaw)),radians(tilt+5*sin(yaw)),0)
    if attack is None:
        target = (target[0]-1.18, target[1], target[2]+.66)
    head.location = target
    head.rotation_euler.x = radians(roll+7)
    head.rotation_euler.y = radians(nod-20)
    global last_blink
    if blink != last_blink:
        sculpt.mask(features, blink)
        last_blink = blink
    # The neck leaves the collar along the shell's own axis, then leans to the head in one easy curve.
    top = V(target)
    foot, stem = mount((3.05,0,3.6)), mount((2.75,0,6.6))
    if attack in (2,3):
        top += V((-1.1,0,-.35))
        bow = V((.35,0,1.75))
    elif attack == 0:
        top += V((-.6,0,.2))
        bow = V((.1,0,.9))
    elif attack == 1:
        bow = V((.35,0,0))
    else:
        bow = V((-.75,0,.1))
    low = stem.lerp(top,.34)+bow
    high = stem.lerp(top,.7)+bow*.75
    sculpt.column(parts, [(*foot,2.6),(*stem,1.98),(*low,1.62),(*high,1.5),(*top,1.3)], mount)
    for s in (-1, 1):
        sculpt.tongue(features, s, .88*sin(wave*2+s*.45), wave, attack in (2,3))
    legs(walk,brace,yaw,attack)
    arms(bob,swing,attack,yaw)
