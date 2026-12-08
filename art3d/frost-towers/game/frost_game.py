"""frost_game.py : renders neon's approved Frostmaw defences (round 1, owner OK on the Review Desk 8 Dec 2026) for the
game, in the layout `web/tools/tower-tiers/export3d_buildings.py` reads (the same exporter as every 3D building).

    blender -b <model.blend> --python-exit-code 1 -P frost_game.py -- <out dir> <stem> <x0,y0,x1,y1> <k> <footprint> <mode> [opts]

The model is neon's own .blend (its materials, its lights, its world, its camera direction: nothing about the look is
changed). Only the camera's framing changes: the canvas is FRAME (x0..x1, y0..y1 in 1x game px from the building's
origin), `k` render px a 1x px, the world origin (the model's middle on the ground) on the footprint's middle, which is
(0, footprint / 2) from the origin (`YardGrid.ts`). Neon's scale is kept: 37.5 1x px a Blender unit (150 px at 4x).

Modes (each writes `<out>/<stem>...png`):
  still               base.png (with the ground shadow: a shadow catcher) and alone.png (no ground)
  pulse N AMP         base.png, alone.png, _mask.png (the glowing materials alone) and _pulse-NN.png (N frames of the
                      idle glow, neon's PULSE node at AMP * (1 - cos) / 2, rendered only round the mask);
                      `compose.py` lays them out as cell-NN.png
  damaged SEED        the damaged look: scorched, the tallest crystal snapped and its tip on the ground, debris
  destroyed SEED      the wreck: the low parts kept, everything else fallen into a pile, the crystal shattered
  wallwreck SEED      the Rime Wall's wreck: a stump and its broken blocks round it
"""
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index("--") + 1:]
OUT = Path(ARGS[0])
STEM = ARGS[1]
FRAME = tuple(float(v) for v in ARGS[2].split(","))
K = int(ARGS[3])
FOOT = float(ARGS[4])
MODE = ARGS[5]
OPTS = ARGS[6:]
PPU_1X = 37.5          # neon's scale: 150 px a Blender unit at 4x
SC = bpy.context.scene
OUT.mkdir(parents=True, exist_ok=True)


# ------------------------------------------------------------------------------------------------------------ render
def gpu():
    SC.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "CUDA"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "CUDA"
    SC.cycles.device = "GPU"
    assert any(d.use for d in prefs.devices), "no CUDA device"


def frame_camera():
    x0, y0, x1, y1 = FRAME
    w, h = int(round((x1 - x0) * K)), int(round((y1 - y0) * K))
    gx, gy = (0 - x0) * K, (FOOT / 2 - y0) * K
    cam = SC.camera
    SC.render.resolution_x, SC.render.resolution_y = w, h
    SC.render.resolution_percentage = 100
    SC.render.film_transparent = True
    SC.render.use_border = False
    cam.data.sensor_fit = "HORIZONTAL"
    cam.data.ortho_scale = w / (PPU_1X * K)
    cam.data.shift_x = cam.data.shift_y = 0.0
    for _ in range(5):
        bpy.context.view_layer.update()
        p = world_to_camera_view(SC, cam, Vector((0, 0, 0)))
        cam.data.shift_x += (p.x * w - gx) / w
        cam.data.shift_y -= ((1.0 - p.y) * h - gy) / w
    bpy.context.view_layer.update()
    p = world_to_camera_view(SC, cam, Vector((0, 0, 0)))
    print("CAMERA origin px", round(p.x * w, 2), round((1 - p.y) * h, 2), "want", gx, gy, "canvas", w, h)


def ground():
    """Neon-a's bounce plane (in its approved stills, hidden from the camera) or a new catcher that lights nothing."""
    g = bpy.data.objects.get("_studio_ground") or bpy.data.objects.get("_shadow_ground")
    if g is None:
        bpy.ops.mesh.primitive_plane_add(size=40.0, location=(0, 0, 0))
        g = bpy.context.active_object
        g.name = "_shadow_ground"
        g.visible_glossy = False
        g.visible_diffuse = False
    return g


def render(path, samples, catcher):
    g = ground()
    g.is_shadow_catcher = catcher
    g.visible_camera = catcher
    # without the ground (alone.png, the mask), only the building's outline is read: the ground is left out altogether
    g.hide_render = not catcher
    SC.cycles.samples = samples
    SC.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    print("RENDERED", path)


def still(samples=96):
    render(OUT / f"{STEM}base.png", samples, True)
    render(OUT / f"{STEM}alone.png", 24, False)


def pulse_mats():
    return [m for m in bpy.data.materials if m.use_nodes and m.node_tree and m.node_tree.nodes.get("PULSE")]


def set_pulse(v):
    for m in pulse_mats():
        m.node_tree.nodes["PULSE"].outputs[0].default_value = float(v)


def mask_render():
    """The glowing materials alone (white), every other surface held out, no ground."""
    pm = set(pulse_mats())
    hold = bpy.data.materials.new("_hold")
    hold.use_nodes = True
    nt = hold.node_tree
    nt.nodes.clear()
    nt.links.new(nt.nodes.new("ShaderNodeHoldout").outputs[0], nt.nodes.new("ShaderNodeOutputMaterial").inputs[0])
    white = bpy.data.materials.new("_white")
    white.use_nodes = True
    nt = white.node_tree
    nt.nodes.clear()
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(em.outputs[0], nt.nodes.new("ShaderNodeOutputMaterial").inputs[0])
    saved = []
    for o in bpy.data.objects:
        if o.type != "MESH" or o.name.startswith("_"):
            continue
        saved.append((o, list(o.data.materials)))
        for i, m in enumerate(o.data.materials):
            o.data.materials[i] = white if m in pm else hold
    vt, look, exp, dn = SC.view_settings.view_transform, SC.view_settings.look, SC.view_settings.exposure, \
        SC.cycles.use_denoising
    SC.view_settings.view_transform, SC.view_settings.look, SC.view_settings.exposure = "Raw", "None", 0.0
    SC.cycles.use_denoising = False
    render(OUT / f"{STEM}_mask.png", 16, False)
    for o, mats in saved:
        for i, m in enumerate(mats):
            o.data.materials[i] = m
    SC.view_settings.view_transform, SC.view_settings.look, SC.view_settings.exposure = vt, look, exp
    SC.cycles.use_denoising = dn


def border_from_mask(pad_px):
    img = bpy.data.images.load(str(OUT / f"{STEM}_mask.png"))
    w, h = img.size
    import numpy as np
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    a = a.reshape(h, w, 4)[..., 3]          # rows bottom-up
    ys, xs = np.nonzero(a > 0.004)
    bpy.data.images.remove(img)
    x0, x1 = max(0, xs.min() - pad_px), min(w, xs.max() + 1 + pad_px)
    y0, y1 = max(0, ys.min() - pad_px), min(h, ys.max() + 1 + pad_px)
    SC.render.use_border = True
    SC.render.use_crop_to_border = False
    SC.render.border_min_x, SC.render.border_max_x = x0 / w, x1 / w
    SC.render.border_min_y, SC.render.border_max_y = y0 / h, y1 / h


def pulse(n, amp, samples=96):
    set_pulse(0.0)
    still(samples)
    mask_render()
    border_from_mask(4 * K)
    for i in range(1, n):
        set_pulse(amp * 0.5 * (1 - math.cos(2 * math.pi * i / n)))
        render(OUT / f"{STEM}_pulse-{i:02d}.png", samples, True)
    set_pulse(0.0)
    SC.render.use_border = False


# ------------------------------------------------------------------------------------------------------------ damage
def model_objects():
    return [o for o in bpy.data.objects if o.type == "MESH" and not o.name.startswith("_")]


def separate_loose():
    for o in model_objects():
        bpy.ops.object.select_all(action="DESELECT")
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.separate(type="LOOSE")
        bpy.ops.object.mode_set(mode="OBJECT")
    # world-space meshes with their origin at their middle, unparented, so each moves on its own
    for o in model_objects():
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
        o.data.transform(o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
        c = box_of(o)[2]
        o.data.transform(Matrix.Translation(-c))
        o.location = c
    bpy.context.view_layer.update()


def box_of(o):
    vs = [o.matrix_world @ Vector(c) for c in o.bound_box]
    lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    return lo, hi, (lo + hi) / 2


def main_mat(o):
    """The material most of a piece's faces use."""
    count = {}
    for p in o.data.polygons:
        count[p.material_index] = count.get(p.material_index, 0) + 1
    if not count or not o.data.materials:
        return None
    return o.data.materials[max(count, key=count.get)]


def soot(strength, seed):
    """Every material but the glows darkened in sooty patches (a multiply on its base colour)."""
    pm = set(pulse_mats())
    for m in bpy.data.materials:
        if m in pm or not m.use_nodes or m.name.startswith("_"):
            continue
        nt = m.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is None:
            continue
        inp = bsdf.inputs["Base Color"]
        tex = nt.nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = 3.2
        tex.inputs["Detail"].default_value = 6.0
        tc = nt.nodes.new("ShaderNodeTexCoord")
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Location"].default_value = (seed * 1.7, seed * 0.3, 0)
        nt.links.new(tc.outputs["Object"], mp.inputs[0])
        nt.links.new(mp.outputs[0], tex.inputs["Vector"])
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        e = ramp.color_ramp.elements
        dark = 1.0 - strength
        e[0].position, e[0].color = 0.40, (dark * 0.5, dark * 0.47, dark * 0.45, 1)
        e[1].position, e[1].color = 0.60, (1 - strength * 0.3, 1 - strength * 0.3, 1 - strength * 0.3, 1)
        nt.links.new(tex.outputs["Fac"], ramp.inputs["Fac"])
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        if inp.is_linked:
            nt.links.new(inp.links[0].from_socket, mix.inputs[6])
        else:
            mix.inputs[6].default_value = inp.default_value
        nt.links.new(ramp.outputs["Color"], mix.inputs[7])
        nt.links.new(mix.outputs[2], inp)


def dim_glow(level):
    """The glows weaker (a broken crystal): PULSE below its rest, never under no glow."""
    set_pulse(level)


def cut(o, z, keep_below=True):
    """Cut a closed piece at height z (world), capped; returns the part above as a new object (or None)."""
    top = o.copy()
    top.data = o.data.copy()
    bpy.context.collection.objects.link(top)
    for ob, below in ((o, True), (top, False)):
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        local_z = z - ob.location.z
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, local_z), plane_no=(0, 0, 1),
                                     clear_outer=below, clear_inner=not below)
        edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        if edges:
            bmesh.ops.holes_fill(bm, edges=edges, sides=0)
        bm.to_mesh(ob.data)
        bm.free()
        ob.data.update()
    if len(top.data.vertices) == 0:
        bpy.data.objects.remove(top)
        return None
    return top


def recentre(o):
    bpy.context.view_layer.update()
    c = box_of(o)[2]
    o.data.transform(Matrix.Translation(-(c - o.location)))
    o.location = c
    bpy.context.view_layer.update()


def scene_bvh(objs):
    verts, polys = [], []
    for o in objs:
        base = len(verts)
        mw = o.matrix_world
        verts += [mw @ v.co for v in o.data.vertices]
        polys += [[base + i for i in p.vertices] for p in o.data.polygons]
    return BVHTree.FromPolygons(verts, polys) if polys else None


def rest_on(o, placed, sink=0.02, bvh=None):
    """Drop a piece onto the ground or the pieces under it (rays down through a few of its lowest points)."""
    bpy.context.view_layer.update()
    lo, hi, c = box_of(o)
    floor = 0.0
    bvh = bvh or scene_bvh(placed)
    if bvh:
        for dx, dy in ((0, 0), (-0.4, 0), (0.4, 0), (0, -0.4), (0, 0.4)):
            px = c.x + dx * (hi.x - lo.x) / 2
            py = c.y + dy * (hi.y - lo.y) / 2
            hit = bvh.ray_cast(Vector((px, py, 20.0)), Vector((0, 0, -1)))
            if hit[0] is not None:
                floor = max(floor, hit[0].z)
    o.location.z += floor - lo.z - sink
    bpy.context.view_layer.update()
    return floor


def scatter(o, placed, rng, r0, r1, max_top, around=None, tries=14, sink=0.04):
    """Lay a piece on the ground round the middle (between radius r0 and r1, within `around` degrees of the camera's
    side if given), trying spots until its top stays under max_top: a low pile, not a column."""
    bvh = scene_bvh(placed)
    best = None
    for _ in range(tries):
        if around is None:
            a = rng.uniform(0, 2 * math.pi)
        else:
            a = math.radians(45 + rng.uniform(-around, around))
        rad = math.sqrt(rng.uniform((r0 / r1) ** 2, 1.0)) * r1
        o.location = Vector((math.cos(a) * rad, math.sin(a) * rad, 3.0))
        rest_on(o, placed, sink=sink, bvh=bvh)
        top = box_of(o)[1].z
        if best is None or top < best[0]:
            best = (top, o.location.copy())
        if top <= max_top:
            return
    o.location = best[1]
    bpy.context.view_layer.update()


def lay_down(o, rng):
    """Turn a piece so its longest side lies flat, at a random heading."""
    lo, hi, _ = box_of(o)
    d = hi - lo
    rot = Euler((0, 0, rng.uniform(0, 2 * math.pi)))
    if d.z >= max(d.x, d.y) * 0.8:
        rot = Euler((rng.choice((-1, 1)) * math.radians(rng.uniform(70, 95)), 0, rng.uniform(0, 2 * math.pi)), "ZXY")
    else:
        rot = Euler((math.radians(rng.uniform(-25, 25)), math.radians(rng.uniform(-25, 25)), rng.uniform(0, 6.3)))
    o.rotation_euler = rot
    bpy.context.view_layer.update()


def tallest_glow_piece():
    pm = set(pulse_mats())
    best = None
    for o in model_objects():
        if main_mat(o) in pm:
            lo, hi, _ = box_of(o)
            if best is None or hi.z - lo.z > best[1]:
                best = (o, hi.z - lo.z)
    return best[0] if best else None


# The ground spot in front of the tower, toward the camera (which looks from bearing 45: +x +y).
FRONT = Vector((math.cos(math.radians(45)), math.sin(math.radians(45)), 0))
RIGHT = Vector((math.cos(math.radians(-45)), math.sin(math.radians(-45)), 0))


def damaged(seed):
    rng = random.Random(seed)
    separate_loose()
    soot(0.6, seed)
    dim_glow(-0.10)
    objs = model_objects()
    lo = min(box_of(o)[0].z for o in objs)
    hi = max(box_of(o)[1].z for o in objs)
    crystal = tallest_glow_piece()
    placed = [o for o in objs]
    if crystal is not None:
        clo, chi, cc = box_of(crystal)
        r = max(chi.x - clo.x, chi.y - clo.y) / 2
        z = clo.z + 0.58 * (chi.z - clo.z)
        tip = cut(crystal, z)
        # parts sitting on the crystal above the cut go with its tip
        riders = [o for o in objs if o is not crystal and box_of(o)[0].z > z - 0.02
                  and (box_of(o)[2] - cc).xy.length < r * 1.1]
        if tip is not None:
            recentre(tip)
            bpy.context.view_layer.update()
            pivot = tip.location.copy()
            for ob in riders:
                ob.parent = tip
                ob.matrix_parent_inverse = tip.matrix_world.inverted()
            tip.rotation_euler = Euler((math.radians(-82), 0, math.radians(rng.uniform(-30, 30) - 45)), "XYZ")
            placed = [o for o in placed if o not in riders]
            scatter(tip, [o for o in placed if o is not tip], rng, 1.0, 1.2, 0.45, around=55)
    # debris: copies of a few small pieces of the tower itself, lying at its foot
    smalls = [o for o in objs if o.name in bpy.data.objects and o.parent is None and
              0.06 < max(box_of(o)[1] - box_of(o)[0]) < 0.35]
    rng.shuffle(smalls)
    for i, src in enumerate(smalls[:7]):
        d = src.copy()
        bpy.context.collection.objects.link(d)
        lay_down(d, rng)
        scatter(d, [o for o in model_objects() if o is not d], rng, 0.95, 1.25, 0.3, around=75)
    if crystal is None:
        # no glow crystal (the Snowball Mortar): its highest piece (the loaded snowball) and what sits on it knocked
        # to the ground in front instead
        cands = [o for o in objs if max(box_of(o)[1] - box_of(o)[0]) > 0.12]
        top = max(cands, key=lambda o: box_of(o)[1].z)
        tlo, thi, _ = box_of(top)
        pad = Vector((0.1, 0.1, 0.1))
        group = [o for o in objs if o is not top and all(tlo[i] - pad[i] <= box_of(o)[2][i] <= thi[i] + pad[i]
                                                          for i in range(3))]
        for ob in group:
            ob.parent = top
            ob.matrix_parent_inverse = top.matrix_world.inverted()
        lay_down(top, rng)
        scatter(top, [o for o in objs if o is not top and o not in group], rng, 0.95, 1.2, 0.5, around=55)
    print("DAMAGED", "crystal" if crystal else "no crystal", "height", round(hi - lo, 2))


def destroyed(seed):
    rng = random.Random(seed)
    separate_loose()
    soot(0.75, seed + 3)
    dim_glow(-0.12)
    objs = model_objects()
    pm = set(pulse_mats())
    keep, fall, glow = [], [], []
    for o in objs:
        lo, hi, c = box_of(o)
        if main_mat(o) in pm:
            glow.append(o)
        elif lo.z < 0.06 and hi.z < 0.55:
            keep.append(o)
        elif max(hi - lo) < 0.07:
            bpy.data.objects.remove(o)        # rivets and studs: lost in the rubble
        else:
            fall.append(o)
    # the crystal in three chunks
    chunks = []
    for g in glow:
        lo, hi, c = box_of(g)
        if hi.z - lo.z > 0.5:
            parts = [g]
            for f in (0.66, 0.33):
                z = lo.z + f * (hi.z - lo.z)
                piece = cut(g, z)
                if piece is not None:
                    recentre(piece)
                    parts.append(piece)
            recentre(g)
            chunks += parts
        else:
            chunks.append(g)
    placed = list(keep)
    pile = sorted(fall, key=lambda o: -(box_of(o)[1] - box_of(o)[0]).length)
    for o in pile:
        lay_down(o, rng)
        o.scale = (0.85, 0.85, 0.85)
        scatter(o, placed, rng, 0.0, 0.95, 0.55)
        placed.append(o)
    for o in chunks:
        lay_down(o, rng)
        o.scale = (0.8, 0.8, 0.8)
        scatter(o, placed, rng, 0.3, 0.95, 0.65, around=80)
        placed.append(o)
    print("DESTROYED kept", len(keep), "fallen", len(pile), "crystal chunks", len(chunks))


def split(p, co, no):
    """A closed piece cut in two along a plane (world point co, normal no), both halves capped; the halves that hold
    anything."""
    q = p.copy()
    q.data = p.data.copy()
    bpy.context.collection.objects.link(q)
    out = []
    for ob, side in ((p, True), (q, False)):
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        res = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co - ob.location,
                                     plane_no=Vector(no).normalized(), clear_outer=side, clear_inner=not side)
        edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        if edges:
            bmesh.ops.holes_fill(bm, edges=edges, sides=0)
        bm.to_mesh(ob.data)
        bm.free()
        if len(ob.data.vertices):
            recentre(ob)
            out.append(ob)
        else:
            bpy.data.objects.remove(ob)
    return out


def wallwreck(seed):
    """The Rime Wall's wreck: a stump a quarter of its height, the rest broken into blocks lying round it."""
    rng = random.Random(seed)
    soot(0.25, seed)
    wall = model_objects()[0]
    lo, hi, c = box_of(wall)
    h = hi.z - lo.z
    upper = cut(wall, lo.z + 0.24 * h)
    blocks = []
    if upper is not None:
        recentre(upper)
        pieces = [upper]
        for no in ((1, 0.3, 0), (-0.3, 1, 0), (0.2, -0.1, 1)):
            nxt = []
            for p in pieces:
                pc = box_of(p)[2] + Vector((rng.uniform(-0.04, 0.04), rng.uniform(-0.04, 0.04), 0))
                nxt += split(p, pc, no)
            pieces = nxt
        blocks = pieces
    placed = [wall]
    for b in sorted(blocks, key=lambda o: -(box_of(o)[1] - box_of(o)[0]).length):
        lay_down(b, rng)
        b.scale = (0.8, 0.8, 0.8)
        scatter(b, placed, rng, 0.2, 0.62, lo.z + 0.42 * h, sink=0.03)
        placed.append(b)
    print("WALLWRECK blocks", len(blocks))


# -------------------------------------------------------------------------------------------------------------- main
gpu()
# TURN=<object>:<degrees>: an object turned about its up axis first (the Mortar's turret to the heading of its still)
if __import__("os").environ.get("TURN"):
    _name, _deg = __import__("os").environ["TURN"].split(":")
    bpy.data.objects[_name].rotation_euler = (0, 0, -math.radians(float(_deg)))
    bpy.context.view_layer.update()
frame_camera()
if MODE == "still":
    still()
elif MODE == "pulse":
    pulse(int(OPTS[0]), float(OPTS[1]))
elif MODE == "damaged":
    damaged(int(OPTS[0]) if OPTS else 1)
    still()
elif MODE == "destroyed":
    destroyed(int(OPTS[0]) if OPTS else 1)
    still()
elif MODE == "wallwreck":
    wallwreck(int(OPTS[0]) if OPTS else 1)
    still()
else:
    raise SystemExit("unknown mode " + MODE)
print("DONE", MODE, STEM)
