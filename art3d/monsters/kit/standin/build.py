"""A short, asymmetric biped facing +X. All positions in local units."""
from math import sin, cos, tau
import bpy
from paint import paint


def empty(name, parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    return obj


def ball(name, parent, pos, radii, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20)
    obj = bpy.context.object
    obj.name, obj.parent, obj.location, obj.scale = name, parent, pos, radii
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj


def build():
    global chest, feet, arms, tail, eyes
    root = empty("Root")
    chest = empty("Chest", root)
    tail = empty("Tail", chest)
    tail.location = (-.6, 0, -.27)
    feet, arms, eyes = {}, {}, {}
    skin = paint("Grape", (.19, .042, .48), (.49, .16, .81), scale=3)
    amber = paint("Mango", (1, .24, .008), (1, .67, .04), streak=2)
    red = paint("Scarlet", (.85, .008, .012), (1, .055, .023))
    ice = paint("Turquoise", (.003, .54, .65), (.06, 1, .85))
    cream = paint("Vanilla", (.95, .76, .47), (1, .98, .78))
    ink = paint("Ink", (.008, .003, .019), (.02, .008, .035), wear=.02)
    ball("Body", chest, (0, 0, 0), (.79, .77, .86), skin)
    ball("Bib", chest, (.47, 0, -.23), (.37, .55, .52), cream)
    ball("Nose", chest, (.86, 0, .015), (.32, .34, .24), amber)
    ball("Stem", tail, (-.21, 0, .04), (.41, .14, .15), skin).rotation_euler.y = .35
    ball("Tuft", tail, (-.49, 0, .17), (.21, .22, .24), amber)
    for side in (-1, 1):
        feet[side] = ball("Foot", root, (0, side*.38, .21), (.42, .28, .21), amber)
        ball("Ankle", feet[side], (-.12, 0, 1), (.53, .65, 1.15), skin)
        arms[side] = ball("Arm", chest, (0, side*.76, -.18), (.29, .24, .43),
                          red if side == 1 else ice)
        eye = eyes[side] = empty("Eye", chest)
        eye.location = (.596, side*.331, .355)
        ball("Eye", eye, (0, 0, 0), (.245, .256, .29), ice if side == 1 else amber)
        ball("Pupil", eye, (.195, side*.05, .018), (.09, .139, .165), ink)
        ball("Glint", eye, (.271, side*.06, .082), (.035, .052, .054), cream)
        ball("Ear", chest, (-.11, side*.49, .68), (.16, .16, .31), skin).rotation_euler.x = -side*.48
    return root


def pose(row_name, phase):
    t = tau * phase
    idle = row_name == "idle"
    walk = row_name == "walk"
    hit = [0, -.16, .32, .16, .03][round(phase*5) % 5] if row_name == "attack" else 0
    breath = .05*sin(t) if idle else 0
    chest.location = (hit, 0, 1.08 + breath + (.115*abs(sin(t)) if walk else 0))
    chest.scale.z = 1 + breath - hit*.5
    chest.rotation_euler.y = hit*.75
    tail.rotation_euler.z = .55*sin(t)
    tail.rotation_euler.y = .28*cos(t)
    for side in (-1, 1):
        step = side*sin(t) if walk else 0
        feet[side].location.x = .06 + .24*step
        feet[side].location.z = .21 + (.2*max(0, side*cos(t)) if walk else 0)
        arms[side].location.x = -.31*step + hit
        arms[side].rotation_euler.y = .63*step - 2*hit + breath
        eyes[side].scale.z = .16 if idle and phase == .625 else 1
