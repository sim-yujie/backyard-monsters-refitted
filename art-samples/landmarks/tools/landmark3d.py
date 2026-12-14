"""landmark3d.py : a landmark decoration in Blender, from models/<name>.json (models.py), in the game's 3D building look:
the approved Twig/Pebble/Putty/Hatchery/HCC family's camera, light and render settings (copied from
art-samples/traps-3d/base/hcc.py: orthographic, 30 degrees up, from the viewer's side; the sun from the upper left;
the sky world; Standard view; no outline), at the decoration's footprint.

    blender -b --factory-startup -P landmark3d.py -- NAME MODE [SIZE] [K]
      MODE plain   render/NAME/plain.png      the OSM shape alone, light clay, every part at its OSM height
      MODE styled  render/NAME/styled.png     the game model with its ground shadow (for sheets)
                   render/NAME/alone.png      the model alone (transparent), render/NAME/shadow.png its shadow alone
      MODE shadow  render/NAME/shadow-wide.png  the shadow alone in a frame wide enough for all of it (styled's
                   frame cut tall landmarks' shadows off in a straight line on the right; desk landmarks-r2)
      SIZE         footprint in game units (default 70: the Wonders' and Flash statues' size)
      K            render pixels per game pixel (default 4; 8 for game files)
render/NAME/frame.json: the frame in game pixels from the footprint's top corner (the game's building origin).

Scale: the footprint (SIZE game units) is a ground square of SIZE / 7.0711 world units (a game unit is 1/sqrt(2) of a
screen pixel across: toIso(x, y) = (x - y, (x + y) / 2)); the model is scaled so its plan fills FILL of that square,
heights times `vex` (landmarks are flat for their size; the game's buildings are chunky).
"""
import json
import math
import os
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
ARGS = sys.argv[sys.argv.index("--") + 1:]
NAME, MODE = ARGS[0], ARGS[1]
SIZE = float(ARGS[2]) if len(ARGS) > 2 else 70.0
K = int(ARGS[3]) if len(ARGS) > 3 else 4
MODEL = json.loads((ROOT / "models" / f"{NAME}.json").read_text())
OPTS = MODEL.get("opts") or {}
OUT = ROOT / "render" / NAME
OUT.mkdir(parents=True, exist_ok=True)
EL = 30.0
SX, SY, SZ = 10 * math.cos(math.radians(45)), 10 * math.sin(math.radians(45)) * math.sin(math.radians(EL)), \
    10 * math.cos(math.radians(EL))
SIDE = SIZE / SX                    # the footprint's side in world units
FILL = float(OPTS.get("fill", 0.86))
GROUND = 0.0
rng = random.Random(7)


# ------------------------------------------------------------------------------------------------------- scene
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "CUDA"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "CUDA"
    sc.cycles.device = "GPU"
    print("DEVICES", [(d.name, d.type, d.use) for d in prefs.devices])
    return sc


SC = reset()
COLL = SC.collection


def srgb(r, g, b, a=1.0):
    def f(c):
        c /= 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (f(r), f(g), f(b), a)


class NT:
    """Node-tree helper, as hcc.py's."""

    def __init__(self, name):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.t = self.m.node_tree
        self.t.nodes.clear()
        self.out = self.n("ShaderNodeOutputMaterial")
        self.bsdf = self.n("ShaderNodeBsdfPrincipled")
        self.link(self.bsdf.outputs[0], self.out.inputs["Surface"])

    def n(self, kind, **props):
        node = self.t.nodes.new(kind)
        for k, v in props.items():
            setattr(node, k, v)
        return node

    def link(self, a, b):
        self.t.links.new(a, b)

    def sock(self, node, name, kind=None, out=False):
        for s in (node.outputs if out else node.inputs):
            if s.name == name and (kind is None or s.type == kind):
                return s
        raise KeyError(name)

    def coords(self, scale=(1, 1, 1), kind="Object"):
        tc = self.n("ShaderNodeTexCoord")
        mp = self.n("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = scale
        mp.inputs["Location"].default_value = (rng.uniform(1, 9), rng.uniform(1, 9), rng.uniform(1, 9))
        self.link(tc.outputs[kind], mp.inputs["Vector"])
        return mp.outputs[0]

    def ramp(self, fac, stops):
        r = self.n("ShaderNodeValToRGB")
        el = r.color_ramp.elements
        el[0].position, el[0].color = stops[0]
        el[1].position, el[1].color = stops[-1]
        for pos, col in stops[1:-1]:
            e = el.new(pos)
            e.color = col
        self.link(fac, r.inputs[0])
        return r.outputs[0]

    def mix(self, a, b, fac, blend="MIX"):
        m = self.n("ShaderNodeMix", data_type="RGBA", blend_type=blend)
        for sname, v in (("A", a), ("B", b)):
            s = self.sock(m, sname, "RGBA")
            if isinstance(v, tuple):
                s.default_value = v
            else:
                self.link(v, s)
        if isinstance(fac, (int, float)):
            m.inputs[0].default_value = fac
        else:
            self.link(fac, m.inputs[0])
        return self.sock(m, "Result", "RGBA", out=True)

    def noise(self, vec, scale, detail=4.0, rough=0.55, dist=0.0):
        nz = self.n("ShaderNodeTexNoise")
        nz.inputs["Scale"].default_value = scale
        nz.inputs["Detail"].default_value = detail
        nz.inputs["Roughness"].default_value = rough
        nz.inputs["Distortion"].default_value = dist
        self.link(vec, nz.inputs["Vector"])
        return nz.outputs["Fac"]

    def grime(self, col, low=0.0, high=2.6, amount=0.35, ao_min=0.55):
        """Darker toward the ground and in creases (ambient occlusion): Flash's soft dirt (hcc.py)."""
        geo = self.n("ShaderNodeNewGeometry")
        sep = self.n("ShaderNodeSeparateXYZ")
        self.link(geo.outputs["Position"], sep.inputs[0])
        mr = self.n("ShaderNodeMapRange")
        mr.inputs[1].default_value, mr.inputs[2].default_value = low, high
        mr.inputs[3].default_value, mr.inputs[4].default_value = 1.0 - amount, 1.0
        self.link(sep.outputs["Z"], mr.inputs[0])
        ao = self.n("ShaderNodeAmbientOcclusion", samples=8)
        ao.inputs["Distance"].default_value = 0.35
        aor = self.n("ShaderNodeMapRange")
        aor.inputs[3].default_value, aor.inputs[4].default_value = ao_min, 1.0
        self.link(ao.outputs["AO"], aor.inputs[0])
        mul = self.n("ShaderNodeMath", operation="MULTIPLY")
        self.link(mr.outputs[0], mul.inputs[0])
        self.link(aor.outputs[0], mul.inputs[1])
        grey = self.n("ShaderNodeCombineColor")
        for i in range(3):
            self.link(mul.outputs[0], grey.inputs[i])
        m = self.n("ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY")
        m.inputs[0].default_value = 1.0
        if isinstance(col, tuple):
            self.sock(m, "A", "RGBA").default_value = col
        else:
            self.link(col, self.sock(m, "A", "RGBA"))
        self.link(grey.outputs[0], self.sock(m, "B", "RGBA"))
        return self.sock(m, "Result", "RGBA", out=True)

    def bump(self, h, strength=0.2, dist=0.02):
        b = self.n("ShaderNodeBump")
        b.inputs["Strength"].default_value = strength
        b.inputs["Distance"].default_value = dist
        self.link(h, b.inputs["Height"])
        self.link(b.outputs[0], self.bsdf.inputs["Normal"])

    def set(self, **kw):
        names = dict(rough="Roughness", metal="Metallic", spec="Specular IOR Level", coat="Coat Weight")
        for k, v in kw.items():
            s = self.bsdf.inputs[names.get(k, k)]
            if isinstance(v, (int, float, tuple)):
                s.default_value = v
            else:
                self.link(v, s)


MATS = {}
TAPER = {"k": 0.5}


def painted(name, col, rough=0.75, wear=None, wear_k=0.6, scale=1.2, dirt=0.3, spec=0.25, top=None, ao_min=0.55,
            moss=None, moss_k=0.0, streaks=0.0, bump=0.08, high=None):
    """hcc.py's painted(): a colour with worn patches (`wear` shows through), paler on faces turned up (`top`),
    darker toward the ground and in creases; plus `moss` (lichen patches) and `streaks` (rain stains running down)."""
    if name in MATS:
        return MATS[name]
    t = NT(name)
    v = t.coords()
    out = srgb(*col)
    if wear:
        n1 = t.noise(v, scale * 0.9, 3.0, 0.5, 0.2)
        mask = t.ramp(n1, [(0.42, (0, 0, 0, 1)), (0.72, (wear_k,) * 3 + (1,))])
        out = t.mix(out, srgb(*wear), mask)
    if moss:
        n2 = t.noise(v, scale * 1.6, 5.0, 0.65, 0.6)
        mask = t.ramp(n2, [(0.55, (0, 0, 0, 1)), (0.7, (moss_k,) * 3 + (1,))])
        out = t.mix(out, srgb(*moss), mask)
    if streaks:
        v2 = t.coords(scale=(scale * 2.5, scale * 2.5, scale * 0.25))
        n3 = t.noise(v2, 1.0, 6.0, 0.7, 0.3)
        sm = t.ramp(n3, [(0.4, (0, 0, 0, 1)), (0.65, (streaks,) * 3 + (1,))])
        out = t.mix(out, srgb(40, 34, 28), sm)
    if top:
        geo = t.n("ShaderNodeNewGeometry")
        sep = t.n("ShaderNodeSeparateXYZ")
        t.link(geo.outputs["Normal"], sep.inputs[0])
        out = t.mix(out, srgb(*top), t.ramp(sep.outputs["Z"], [(0.3, (0, 0, 0, 1)), (0.85, (1, 1, 1, 1))]))
    out = t.grime(out, GROUND, high or 2.6, dirt, ao_min)
    t.set(**{"Base Color": out, "rough": rough, "spec": spec})
    if bump:
        t.bump(t.noise(v, scale * 6, 5.0, 0.6), bump, 0.01)
    MATS[name] = t.m
    return t.m


def courses(name, col, joint, rows=2.2, rough=0.8, wear=None, top=None, dirt=0.3, high=None, streaks=0.0):
    """Stone or brick laid in courses: thin darker joints every 1/rows world units up, worn patches, grime."""
    if name in MATS:
        return MATS[name]
    t = NT(name)
    geo = t.n("ShaderNodeNewGeometry")
    sep = t.n("ShaderNodeSeparateXYZ")
    t.link(geo.outputs["Position"], sep.inputs[0])
    m = t.n("ShaderNodeMath", operation="MULTIPLY")
    t.link(sep.outputs["Z"], m.inputs[0])
    m.inputs[1].default_value = rows
    fr = t.n("ShaderNodeMath", operation="FRACT")
    t.link(m.outputs[0], fr.inputs[0])
    line = t.ramp(fr.outputs[0], [(0.0, (1, 1, 1, 1)), (0.1, (0, 0, 0, 1)), (0.9, (0, 0, 0, 1)), (1.0, (0.6, 0.6, 0.6, 1))])
    v = t.coords()
    base = srgb(*col)
    if wear:
        n1 = t.noise(v, 1.1, 3.0, 0.5, 0.2)
        base = t.mix(base, srgb(*wear), t.ramp(n1, [(0.4, (0, 0, 0, 1)), (0.72, (0.7, 0.7, 0.7, 1))]))
    out = t.mix(base, srgb(*joint), line)
    if streaks:
        v2 = t.coords(scale=(3.0, 3.0, 0.3))
        sm = t.ramp(t.noise(v2, 1.0, 6.0, 0.7, 0.3), [(0.42, (0, 0, 0, 1)), (0.68, (streaks,) * 3 + (1,))])
        out = t.mix(out, srgb(96, 84, 70), sm)
    if top:
        n2 = t.n("ShaderNodeSeparateXYZ")
        t.link(geo.outputs["Normal"], n2.inputs[0])
        out = t.mix(out, srgb(*top), t.ramp(n2.outputs["Z"], [(0.3, (0, 0, 0, 1)), (0.85, (1, 1, 1, 1))]))
    out = t.grime(out, GROUND, high or 2.6, dirt)
    t.set(**{"Base Color": out, "rough": rough, "spec": 0.2})
    t.bump(t.noise(v, 7.0, 5.0, 0.6), 0.07, 0.01)
    MATS[name] = t.m
    return t.m


def bands(name, a, b, freq, spiral=0.0):
    """Stripes round a dome (St Basil's): horizontal bands, or twisted into a spiral."""
    if name in MATS:
        return MATS[name]
    t = NT(name)
    geo = t.n("ShaderNodeTexCoord")
    sep = t.n("ShaderNodeSeparateXYZ")
    t.link(geo.outputs["Generated"], sep.inputs[0])
    cx = t.n("ShaderNodeMath", operation="SUBTRACT")
    t.link(sep.outputs["X"], cx.inputs[0])
    cx.inputs[1].default_value = 0.5
    cy = t.n("ShaderNodeMath", operation="SUBTRACT")
    t.link(sep.outputs["Y"], cy.inputs[0])
    cy.inputs[1].default_value = 0.5
    at = t.n("ShaderNodeMath", operation="ARCTAN2")
    t.link(cy.outputs[0], at.inputs[0])
    t.link(cx.outputs[0], at.inputs[1])
    f1 = t.n("ShaderNodeMath", operation="MULTIPLY_ADD")
    t.link(sep.outputs["Z"], f1.inputs[0])
    f1.inputs[1].default_value = freq
    f2 = t.n("ShaderNodeMath", operation="MULTIPLY")
    t.link(at.outputs[0], f2.inputs[0])
    f2.inputs[1].default_value = spiral
    t.link(f2.outputs[0], f1.inputs[2])
    sn = t.n("ShaderNodeMath", operation="SINE")
    m3 = t.n("ShaderNodeMath", operation="MULTIPLY")
    t.link(f1.outputs[0], m3.inputs[0])
    m3.inputs[1].default_value = 2 * math.pi
    t.link(m3.outputs[0], sn.inputs[0])
    fac = t.ramp(sn.outputs[0], [(0.45, (0, 0, 0, 1)), (0.55, (1, 1, 1, 1))])
    out = t.mix(srgb(*a), srgb(*b), fac)
    out = t.grime(out, GROUND, 8.0, 0.2, 0.6)
    t.set(**{"Base Color": out, "rough": 0.4, "spec": 0.5})
    MATS[name] = t.m
    return t.m


def grass(name="grass", col=(74, 101, 32), dark=(62, 86, 26), light=(86, 112, 40)):
    if name in MATS:
        return MATS[name]
    t = NT(name)
    v = t.coords()
    n = t.noise(v, 1.6, 4.0, 0.55)
    out = t.ramp(n, [(0.3, srgb(*dark)), (0.55, srgb(*col)), (0.75, srgb(*light))])
    out = t.grime(out, -0.4, 0.3, 0.2, 0.6)
    t.set(**{"Base Color": out, "rough": 0.9, "spec": 0.15})
    t.bump(t.noise(v, 30, 4.0, 0.7), 0.15, 0.01)
    MATS[name] = t.m
    return t.m


def flat(name, col, rough=0.6, emit=0.0):
    if name in MATS:
        return MATS[name]
    t = NT(name)
    t.set(**{"Base Color": srgb(*col), "rough": rough, "spec": 0.3})
    if emit:
        t.bsdf.inputs["Emission Color"].default_value = srgb(*col)
        t.bsdf.inputs["Emission Strength"].default_value = emit
    MATS[name] = t.m
    return t.m


def palette(key):
    """Material by name; the clay of the plain OSM render is a matte light grey."""
    P = {
        "clay": lambda: flat("clay", (214, 210, 202), rough=0.9),
        "sarsen": lambda: painted("sarsen", (150, 146, 132), wear=(186, 180, 160), moss=(126, 138, 92), moss_k=0.55,
                                  top=(174, 170, 156), streaks=0.35, scale=0.9, dirt=0.25, bump=0.25),
        "lintel": lambda: painted("lintel", (156, 150, 134), wear=(192, 186, 166), moss=(130, 142, 96), moss_k=0.5,
                                  top=(178, 174, 160), streaks=0.3, scale=0.9, dirt=0.2, bump=0.25),
        "fallen": lambda: painted("fallen", (140, 138, 124), wear=(176, 172, 152), moss=(118, 134, 80), moss_k=0.7,
                                  top=(184, 182, 164), scale=0.9, dirt=0.25, bump=0.25),
        "blue": lambda: painted("blue", (108, 114, 116), wear=(146, 150, 148), moss=(120, 132, 90), moss_k=0.45,
                                top=(156, 160, 158), scale=1.4, bump=0.2),
        "stone": lambda: painted("stone", (128, 120, 108), wear=(168, 160, 144), top=(176, 168, 150), bump=0.2),
        "travertine": lambda: courses("travertine", (214, 176, 120), (156, 120, 80), rows=2.4, wear=(232, 206, 160),
                                      top=(236, 214, 172), dirt=0.3, high=6.0, streaks=0.45),
        "brick": lambda: courses("brick", (170, 118, 88), (120, 80, 60), rows=4.0, wear=(198, 150, 110),
                                 top=(206, 170, 128), dirt=0.3, high=4.0),
        "ruin": lambda: painted("ruin", (170, 128, 92), wear=(200, 172, 136), top=(210, 186, 150)),
        "arena": lambda: painted("arena", (196, 166, 118), wear=(214, 190, 150), dirt=0.1, bump=0.05),
        "cornice": lambda: painted("cornice", (222, 192, 142), wear=(236, 214, 176), top=(240, 222, 186), dirt=0.2,
                                   high=6.0),
        "marble": lambda: courses("marble", (236, 232, 222), (204, 198, 186), rows=3.0, wear=(246, 244, 238),
                                  top=(250, 248, 242), dirt=0.2, high=8.0),
        "marble_old": lambda: courses("marble_old", (228, 214, 188), (186, 170, 142), rows=3.0, wear=(240, 230, 208),
                                      top=(246, 238, 220), dirt=0.25, high=4.0, streaks=0.35),
        "marble_trim": lambda: painted("marble_trim", (244, 240, 230), wear=(252, 250, 246), top=(252, 250, 246),
                                       dirt=0.1, high=8.0),
        "gold": lambda: painted("gold", (232, 176, 40), rough=0.3, wear=(255, 214, 90), spec=0.8, dirt=0.05,
                                bump=0.0, high=8.0),
        "tent": lambda: bands("tent", (210, 60, 46), (240, 226, 196), 6.0, spiral=0.0),
        "dome_green": lambda: bands("dome_green", (52, 140, 80), (232, 210, 120), 9.0, spiral=3.0),
        "dome_redwhite": lambda: bands("dome_redwhite", (200, 40, 36), (240, 234, 220), 9.0, spiral=3.0),
        "dome_blue": lambda: bands("dome_blue", (40, 100, 180), (236, 236, 236), 9.0, spiral=-3.0),
        "dome_yellow": lambda: bands("dome_yellow", (238, 196, 40), (60, 140, 70), 7.0, spiral=0.0),
        "dome_greenyellow": lambda: bands("dome_greenyellow", (56, 150, 90), (240, 200, 60), 9.0, spiral=-3.0),
        "dome_redgreen": lambda: bands("dome_redgreen", (196, 44, 40), (64, 150, 84), 8.0, spiral=3.0),
        "dome_bluewhite": lambda: bands("dome_bluewhite", (52, 132, 196), (244, 230, 190), 8.0, spiral=0.0),
        "dome_orange": lambda: bands("dome_orange", (236, 132, 36), (40, 120, 70), 9.0, spiral=-3.0),
        "roof_green": lambda: painted("roof_green", (60, 132, 88), wear=(100, 164, 118), top=(96, 160, 112), high=8.0),
        "brick_red": lambda: courses("brick_red", (170, 60, 44), (226, 206, 180), rows=1.4, wear=(196, 92, 70),
                                     dirt=0.25, high=6.0),
        "brick_red2": lambda: courses("brick_red2", (180, 70, 50), (236, 220, 196), rows=2.0, wear=(206, 110, 84),
                                      dirt=0.15, high=8.0),
        "sandstone": lambda: courses("sandstone", (150, 134, 106), (100, 88, 70), rows=5.0, wear=(178, 162, 132),
                                     top=(172, 158, 130), dirt=0.45, high=5.0, streaks=0.8),
        "bridge_blue": lambda: painted("bridge_blue", (120, 170, 214), wear=(236, 240, 244), wear_k=0.35,
                                       top=(170, 206, 232), dirt=0.1, high=6.0),
        "slate": lambda: painted("slate", (84, 90, 100), wear=(120, 126, 136), top=(130, 136, 146), high=8.0),
        "portland": lambda: courses("portland", (204, 196, 176), (160, 152, 134), rows=3.0, wear=(222, 216, 200),
                                    top=(228, 222, 206), dirt=0.25, high=6.0, streaks=0.3),
        "castle_stone": lambda: painted("castle_stone", (150, 144, 132), wear=(180, 174, 160), top=(176, 170, 156),
                                        scale=3.0, bump=0.3, streaks=0.3),
        "plaster": lambda: painted("plaster", (240, 238, 232), wear=(250, 250, 248), top=(252, 252, 250), dirt=0.15,
                                   high=8.0),
        "roof_grey": lambda: courses("roof_grey", (98, 104, 114), (66, 70, 80), rows=6.0, wear=(130, 136, 146),
                                     top=(126, 132, 142), dirt=0.1, high=8.0),
        "lacquer_red": lambda: painted("lacquer_red", (176, 36, 30), wear=(214, 170, 60), wear_k=0.25, dirt=0.2,
                                       high=6.0),
        "glazed_blue": lambda: courses("glazed_blue", (36, 76, 150), (22, 48, 104), rows=8.0, wear=(70, 120, 196),
                                       top=(80, 130, 200), dirt=0.05, high=8.0),
        "wall_grey": lambda: courses("wall_grey", (150, 140, 124), (104, 96, 84), rows=3.0, wear=(176, 168, 150),
                                     top=(184, 176, 160), dirt=0.3, high=3.0, streaks=0.35),
        "marble_shade": lambda: painted("marble_shade", (150, 146, 138), wear=(176, 172, 164), dirt=0.2, high=8.0),
        "pit": lambda: painted("pit", (96, 70, 52), wear=(126, 94, 70), dirt=0.5),
    }
    return P[key]()


def link(ob, parent=None):
    COLL.objects.link(ob)
    if parent:
        ob.parent = parent
    return ob


def mesh_ob(name, bm, mat, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    link(ob)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    return ob


# ------------------------------------------------------------------------------------------------- geometry
def clean_ring(r):
    out = []
    for q in r:
        if not out or (abs(q[0] - out[-1][0]) > 1e-4 or abs(q[1] - out[-1][1]) > 1e-4):
            out.append(q)
    if len(out) > 1 and abs(out[0][0] - out[-1][0]) < 1e-4 and abs(out[0][1] - out[-1][1]) < 1e-4:
        out.pop()
    return out


def area2(r):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:] + r[:1]))


def prism_bm(rings, z0, z1, xf, taper=1.0):
    """Extrude rings (outer + holes) from z0 to z1 (the top shrunk to `taper` round the middle). xf maps (x, y, z)
    metres -> world."""
    rings = [clean_ring(r) for r in rings]
    if taper != 1.0 and rings and rings[0]:
        cx = sum(q[0] for q in rings[0]) / len(rings[0])
        cy = sum(q[1] for q in rings[0]) / len(rings[0])
        xf0 = xf
        xf = (lambda x, y, z: xf0(cx + (x - cx) * (taper if z >= z1 - 1e-6 else 1.0),
                                  cy + (y - cy) * (taper if z >= z1 - 1e-6 else 1.0), z))
    rings = [r for r in rings if len(r) >= 3]
    if not rings:
        return None
    bm = bmesh.new()
    tris = tessellate_polygon([[Vector((q[0], q[1], 0)) for q in r] for r in rings])
    flat = [q for r in rings for q in r]
    top = [bm.verts.new(xf(q[0], q[1], z1)) for q in flat]
    bot = [bm.verts.new(xf(q[0], q[1], z0)) for q in flat]
    for a, b, c in tris:
        for vs, flip in ((top, False), (bot, True)):
            try:
                bm.faces.new((vs[a], vs[c], vs[b]) if flip else (vs[a], vs[b], vs[c]))
            except ValueError:
                pass
    i0 = 0
    for r in rings:
        n = len(r)
        for i in range(n):
            j = (i + 1) % n
            try:
                bm.faces.new((bot[i0 + i], bot[i0 + j], top[i0 + j], top[i0 + i]))
            except ValueError:
                pass
        i0 += n
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def roof_bm(bm, ring, z0, h, shape, xf):
    """A roof on the outer ring: pyramidal (to the middle), dome/round (a dome by shrinking the ring), onion, gabled
    (a ridge along the long side; four-cornered rings) or hipped (a shorter ridge)."""
    ring = clean_ring(ring)
    n = len(ring)
    if n < 3 or h <= 0:
        return
    cx = sum(q[0] for q in ring) / n
    cy = sum(q[1] for q in ring) / n
    if shape == "taper":
        prof = [(0.0, 1.0), (1.0, TAPER["k"])]
    if shape in ("dome", "round", "onion", "bud", "taper"):
        if shape in ("dome", "round"):
            prof = [(0.0, 1.0), (0.25, 0.97), (0.5, 0.87), (0.7, 0.71), (0.85, 0.53), (0.95, 0.3), (1.0, 0.0)]
        if shape == "bud":
            prof = [(0.0, 1.0), (0.12, 1.06), (0.3, 1.0), (0.5, 0.82), (0.7, 0.55), (0.86, 0.28), (1.0, 0.0)]
        if shape == "onion":
            prof = [(0.0, 1.0), (0.15, 1.18), (0.32, 1.22), (0.5, 1.05), (0.65, 0.7), (0.8, 0.35), (0.92, 0.12), (1.0, 0.0)]
        rows = []
        for t, s in prof:
            rows.append([bm.verts.new(xf(cx + (q[0] - cx) * s, cy + (q[1] - cy) * s, z0 + h * t)) for q in ring])
        for r0, r1 in zip(rows, rows[1:]):
            for i in range(n):
                j = (i + 1) % n
                try:
                    bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
                except ValueError:
                    pass
        if shape == "taper":
            try:
                bm.faces.new(rows[-1])
                bm.faces.new(rows[0][::-1])
            except ValueError:
                pass
        return
    if shape in ("gabled", "hipped") and n == 4:
        e = [math.dist(ring[i], ring[(i + 1) % 4]) for i in range(4)]
        k = 0 if e[0] + e[2] >= e[1] + e[3] else 1     # the long sides are k and k+2
        a0, a1 = ring[k], ring[(k + 1) % 4]
        b0, b1 = ring[(k + 3) % 4], ring[(k + 2) % 4]
        m0 = ((a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2)
        m1 = ((a1[0] + b1[0]) / 2, (a1[1] + b1[1]) / 2)
        if shape == "hipped":
            w = min(e) / 2
            L = math.dist(m0, m1)
            f = min(0.45, w / max(L, 1e-3))
            m0, m1 = (m0[0] + (m1[0] - m0[0]) * f, m0[1] + (m1[1] - m0[1]) * f), \
                (m1[0] + (m0[0] - m1[0]) * f, m1[1] + (m0[1] - m1[1]) * f)
        va = [bm.verts.new(xf(q[0], q[1], z0)) for q in (a0, a1, b1, b0)]
        r0 = bm.verts.new(xf(m0[0], m0[1], z0 + h))
        r1 = bm.verts.new(xf(m1[0], m1[1], z0 + h))
        for f in ((va[0], va[1], r1, r0), (va[2], va[3], r0, r1), (va[1], va[2], r1), (va[3], va[0], r0)):
            try:
                bm.faces.new(f)
            except ValueError:
                pass
        return
    apex = bm.verts.new(xf(cx, cy, z0 + h))
    vs = [bm.verts.new(xf(q[0], q[1], z0)) for q in ring]
    for i in range(n):
        try:
            bm.faces.new((vs[i], vs[(i + 1) % n], apex))
        except ValueError:
            pass


def offset_strip(pts, d):
    """The two sides of a polyline offset by d (mitred, capped at 3 d)."""
    left, right = [], []
    n = len(pts)
    for i in range(n):
        p = Vector((pts[i][0], pts[i][1]))
        a = Vector((pts[max(i - 1, 0)][0], pts[max(i - 1, 0)][1]))
        b = Vector((pts[min(i + 1, n - 1)][0], pts[min(i + 1, n - 1)][1]))
        t = (b - a)
        if t.length < 1e-6:
            t = Vector((1, 0))
        t.normalize()
        nrm = Vector((-t.y, t.x))
        left.append(list(p + nrm * d))
        right.append(list(p - nrm * d))
    return left, right


def wall_bm(pts, w, z0, z1, xf):
    """A wall along a polyline: a strip of width w extruded z0..z1."""
    left, right = offset_strip(pts, w / 2)
    return prism_bm([left + right[::-1]], z0, z1, xf)


def centroid(r):
    return sum(q[0] for q in r) / len(r), sum(q[1] for q in r) / len(r)


def resample(pts, step):
    out = [pts[0]]
    for a, b in zip(pts, pts[1:]):
        d = math.dist(a, b)
        k = max(1, int(d / step))
        out += [[a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k] for j in range(1, k + 1)]
    return out


HILL = dict(H=22.0, sigma=40.0, tilt=0.08)


def hill_at(x, y):
    """Metres of hill under (x, y): a ridge along the wall's line (opts.ridge), falling off to both sides, and
    rising a little toward the back (the Great Wall on its mountain)."""
    ridge = OPTS.get("ridge")
    if not ridge:
        return 0.0
    best = 1e9
    for a, b in zip(ridge, ridge[1:]):
        ax, ay, bx, by = a[0], a[1], b[0], b[1]
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy or 1e-9
        t = max(0.0, min(1.0, ((x - ax) * dx + (y - ay) * dy) / L2))
        best = min(best, math.hypot(x - ax - t * dx, y - ay - t * dy))
    return HILL["H"] * math.exp(-(best / HILL["sigma"]) ** 2) + HILL["tilt"] * (y - x) * 0.5


def merlons(bm, line, z, hz, xf, step=2.6, size=(1.0, 0.7, 1.3), inset=0.0):
    """Battlements: small blocks every `step` metres along a line, standing on z (plus the hill)."""
    for p in resample(line, step)[::1]:
        x, y = p
        base = z + hz(x, y)
        sx, sy, sz = size
        vs = [bm.verts.new(xf(x + dx, y + dy, base + dz)) for dz in (0, sz) for dx, dy in
              ((-sx / 2, -sy / 2), (sx / 2, -sy / 2), (sx / 2, sy / 2), (-sx / 2, sy / 2))]
        for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            bm.faces.new([vs[k] for k in f])


# ----------------------------------------------------------------------------------------------- fitting
def all_points(solids):
    for s in solids:
        for r in s.get("rings", []):
            yield from r
        yield from s.get("pts", [])


def fit(solids):
    pts = list(all_points(solids))
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    ext = max(max(xs) - min(xs), max(ys) - min(ys))
    s = SIDE * FILL / ext
    vex = float(OPTS.get("vex", 1.0))
    print(f"FIT extent {ext:.1f} m -> {SIDE * FILL:.2f} wu, scale {s:.4f} wu/m, 1 game px = {1 / (s * SX):.2f} m")

    FITV.update(cx=cx, cy=cy, s=s, vex=vex)

    shx, shy = OPTS.get("shear", (0.0, 0.0))

    def xf(x, y, z):
        return Vector(((x + z * shx - cx) * s, (y + z * shy - cy) * s, z * s * vex))
    return xf, s


FITV = {}


def rough_up(ob, amount):
    """Chunky rock: bevel, subdivide, displace by noise (Stonehenge's stones)."""
    bv = ob.modifiers.new("bevel", "BEVEL")
    bv.width = amount * 1.2
    bv.segments = 2
    bv.limit_method = "ANGLE"
    sub = ob.modifiers.new("sub", "SUBSURF")
    sub.levels = 2
    sub.render_levels = 2
    tex = bpy.data.textures.new(f"rock-{ob.name}", "CLOUDS")
    tex.noise_scale = 0.18
    tex.noise_depth = 2
    dp = ob.modifiers.new("disp", "DISPLACE")
    dp.texture = tex
    dp.strength = amount * 0.9
    dp.mid_level = 0.5
    dp.texture_coords = "GLOBAL"
    for p in ob.data.polygons:
        p.use_smooth = True


def build(solids, styled):
    xf, s = fit(solids)
    objs, pairs = [], []
    for i, so in enumerate(solids):
        if so.get("ghost"):                 # only sets the fit (detail.py builds the landmark itself)
            continue
        mat = palette("clay" if not styled else so["mat"])
        if so["kind"] == "prism":
            wall_top = so["z1"] - (so.get("roof_h") or 0.0) if so.get("roof", "flat") != "flat" else so["z1"]
            hz = hill_at(*centroid(so["rings"][0])) if so.get("hill") else 0.0
            xfz = (lambda x, y, z, hz=hz: xf(x, y, z + hz))
            bm = prism_bm(so["rings"], so["z0"], max(so["z0"] + 0.01, wall_top), xfz,
                          taper=so.get("taper", 1.0) if so.get("roof") != "taper" else 1.0)
            if bm is None:
                continue
            if so.get("roof", "flat") != "flat":
                TAPER["k"] = so.get("taper", 0.5)
                roof_bm(bm, so["rings"][0], wall_top, so["roof_h"], so["roof"], xfz)
            if so.get("merlons"):
                merlons(bm, so["rings"][0] + so["rings"][0][:1], so["z1"], lambda x, y: hz, xf, inset=0.5)
            ob = mesh_ob(f"s{i}", bm, mat)
            if styled and so.get("rock"):
                rough_up(ob, so.get("bevel", 0.1) * s * 1.0 + 0.02)
            elif styled and so.get("bevel"):
                bv = ob.modifiers.new("bevel", "BEVEL")
                bv.width = so["bevel"] * s
                bv.segments = 2
                bv.limit_method = "ANGLE"
            objs.append(ob)
            pairs.append((so, ob))
        elif so["kind"] == "wall":
            if so.get("hill"):
                pts = resample(so["pts"], 2.0)
                xfh = (lambda x, y, z: xf(x, y, z + hill_at(x, y)))
            else:
                pts, xfh = so["pts"], xf
            bm = wall_bm(pts, so["w"], so["z0"], so["z1"], xfh)
            if bm is None:
                continue
            if so.get("merlons"):
                left, right = offset_strip(pts, so["w"] / 2 - 0.35)
                for side in (left, right):
                    merlons(bm, side, so["z1"], (lambda x, y: hill_at(x, y)) if so.get("hill") else (lambda x, y: 0),
                            xf)
            ob = mesh_ob(f"s{i}", bm, mat)
            objs.append(ob)
            pairs.append((so, ob))
        elif so["kind"] == "cyl":
            bm = bmesh.new()
            n = 12
            ring = [[so["x"] + so["r"] * math.cos(2 * math.pi * k / n), so["y"] + so["r"] * math.sin(2 * math.pi * k / n)]
                    for k in range(n)]
            bm.free()
            bm = prism_bm([ring], so["z0"], so["z1"], xf)
            ob = mesh_ob(f"s{i}", bm, mat, smooth=True)
            objs.append(ob)
            pairs.append((so, ob))
    if styled and any(so.get("arcade") for so in solids):
        ELLIPSE["e"] = ellipse_of(solids)
        for so, ob in pairs:
            if so.get("arcade"):
                arcade(ob, so, xf, s)
    return objs, xf, s


ELLIPSE = {}


def ellipse_of(solids):
    """The Colosseum's outer ellipse (middle, axes, angle) from all its points, in metres."""
    pts = list(all_points(solids))
    n = len(pts)
    mx, my = sum(p[0] for p in pts) / n, sum(p[1] for p in pts) / n
    sxx = sum((p[0] - mx) ** 2 for p in pts)
    syy = sum((p[1] - my) ** 2 for p in pts)
    sxy = sum((p[0] - mx) * (p[1] - my) for p in pts)
    ang = 0.5 * math.atan2(2 * sxy, sxx - syy)
    ca, sa = math.cos(ang), math.sin(ang)
    u = [(p[0] - mx) * ca + (p[1] - my) * sa for p in pts]
    v = [-(p[0] - mx) * sa + (p[1] - my) * ca for p in pts]
    return mx, my, max(map(abs, u)), max(map(abs, v)), ang


def arcade(ob, so, xf, s):
    """Cut arches round an elliptical wall (the Colosseum): `arcade` storeys of round-headed openings, 80 bays round
    the ellipse (as the real one), on the attic (4th storey) small square windows in every other bay. Each opening is
    a radial box with a round top, long enough to pass through the wall; all of a wall's openings are one boolean."""
    mx, my, A, B, ang = ELLIPSE["e"]
    ca, sa = math.cos(ang), math.sin(ang)
    st = [0.0] + so["storeys"] + [so["z1"]]
    bm = bmesh.new()
    nb = 80
    for i in range(nb):
        t = 2 * math.pi * (i + 0.5) / nb
        ex, ey = A * math.cos(t), B * math.sin(t)
        nx, ny = math.cos(t) / A, math.sin(t) / B            # the ellipse's normal
        ln = math.hypot(nx, ny)
        nx, ny = nx / ln, ny / ln
        px, py = mx + ex * ca - ey * sa, my + ex * sa + ey * ca
        dx, dy = nx * ca - ny * sa, nx * sa + ny * ca            # outward, in plan
        tx, ty = -dy, dx
        bay = 2 * math.pi * math.hypot(A * math.sin(t), B * math.cos(t)) / nb
        for k in range(so["arcade"]):
            z0, z1 = st[k], st[k + 1]
            if z1 > so["z1"] + 0.5:
                break
            attic = k == 3
            if attic and i % 2:
                continue
            w = bay * (0.3 if attic else 0.5)
            hb = (z1 - z0) * (0.22 if attic else 0.5)
            zb = z0 + (z1 - z0) * (0.45 if attic else 0.1) + (0.0 if k else 0.6)
            prof = [(-w / 2, zb), (w / 2, zb), (w / 2, zb + hb)]
            if not attic:
                prof += [(w / 2 * math.cos(a), zb + hb + w / 2 * math.sin(a)) for a in
                         [math.pi * j / 8 for j in range(1, 8)]]
            prof += [(-w / 2, zb + hb)]
            depth = 32.0
            for side in (0, 1):
                pass
            vs0 = [bm.verts.new(xf(px + tx * u - dx * depth, py + ty * u - dy * depth, z)) for u, z in prof]
            vs1 = [bm.verts.new(xf(px + tx * u + dx * 6, py + ty * u + dy * 6, z)) for u, z in prof]
            m = len(prof)
            bm.faces.new(vs0[::-1])
            bm.faces.new(vs1)
            for j in range(m):
                bm.faces.new((vs0[j], vs0[(j + 1) % m], vs1[(j + 1) % m], vs1[j]))
    if not bm.verts:
        bm.free()
        return
    cut = mesh_ob(f"{ob.name}-cut", bm, palette("clay"))
    cut.hide_render = True
    cut.hide_viewport = True
    bo = ob.modifiers.new("arches", "BOOLEAN")
    bo.operation = "DIFFERENCE"
    bo.solver = "EXACT"
    bo.use_self = True
    bo.object = cut
    bpy.context.view_layer.objects.active = ob
    nv = len(ob.data.vertices)
    bm0 = bmesh.new()
    bm0.from_mesh(ob.data)
    bad = sum(1 for e in bm0.edges if not e.is_manifold)
    bm0.free()
    bpy.ops.object.modifier_apply(modifier="arches")
    print(f"ARCADE {ob.name} z1={so['z1']} verts {nv} -> {len(ob.data.vertices)}, non-manifold edges before {bad}")
    bpy.data.objects.remove(cut)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()


def lawn():
    """A round lawn a little above the yard, its edge rounded, with a low grass bank round it (Stonehenge's henge)."""
    R = SIDE * 0.5 * 0.96
    bm = bmesh.new()
    prof = [(0.0, -0.06), (0.96, -0.06), (0.985, -0.02), (0.995, 0.0), (0.93, 0.02), (0.88, 0.05), (0.83, 0.02), (0.7, 0.02),
            (0.0, 0.03)]
    n = 96
    rows = [[bm.verts.new((R * r * math.cos(2 * math.pi * i / n), R * r * math.sin(2 * math.pi * i / n), z))
             for i in range(n)] for r, z in prof]
    for r0, r1 in zip(rows, rows[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = mesh_ob("plinth", bm, grass("lawn", col=(75, 100, 32), dark=(66, 90, 28), light=(84, 108, 37)), smooth=True)
    return ob


def ridge():
    """A hill (heightfield) filling the footprint, the ridge along the wall's line (hill_at), grass and rock."""
    a = SIDE * 0.5 * 0.97
    n = 64
    bm = bmesh.new()
    f = FITV
    vs = []
    for i in range(n + 1):
        row = []
        for j in range(n + 1):
            wx, wy = -a + 2 * a * i / n, -a + 2 * a * j / n
            x, y = wx / f["s"] + f["cx"], wy / f["s"] + f["cy"]
            edge = min(1.0, (a - max(abs(wx), abs(wy))) / (0.12 * a))     # down to the yard at the edges
            row.append(bm.verts.new((wx, wy, max(0.0, hill_at(x, y)) * f["s"] * f["vex"] * edge + 0.02)))
        vs.append(row)
    for i in range(n):
        for j in range(n):
            bm.faces.new((vs[i][j], vs[i + 1][j], vs[i + 1][j + 1], vs[i][j + 1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    t = NT("ridge")
    geo = t.n("ShaderNodeNewGeometry")
    sep = t.n("ShaderNodeSeparateXYZ")
    t.link(geo.outputs["Normal"], sep.inputs[0])
    v = t.coords()
    gr = t.ramp(t.noise(v, 1.6, 4.0, 0.55), [(0.3, srgb(78, 118, 30)), (0.6, srgb(104, 146, 44)), (0.8, srgb(132, 166, 66))])
    rock = t.ramp(t.noise(v, 3.0, 5.0, 0.6), [(0.3, srgb(120, 112, 98)), (0.7, srgb(160, 150, 132))])
    out = t.mix(rock, gr, t.ramp(sep.outputs["Z"], [(0.72, (0, 0, 0, 1)), (0.88, (1, 1, 1, 1))]))
    out = t.grime(out, -0.2, 2.0, 0.25, 0.6)
    t.set(**{"Base Color": out, "rough": 0.9, "spec": 0.15})
    t.bump(t.noise(v, 12, 5.0, 0.7), 0.3, 0.02)
    return mesh_ob("plinth", bm, t.m, smooth=True)


def scale_pt(x, y):
    f = FITV
    return ((x - f["cx"]) * f["s"], (y - f["cy"]) * f["s"])


def plinth(kind):
    if kind == "lawn":
        return lawn()
    if kind == "ridge":
        return ridge()
    """The decoration's ground: a slab filling the footprint, its edge bevelled, a little lower than the yard."""
    bm = bmesh.new()
    a = SIDE * 0.5 * 0.97
    h = 0.18
    for z, k in ((0.0, 1.0),):
        pass
    bmesh.ops.create_cube(bm, size=1.0)
    pr = OPTS.get("plinth_rect")        # a slab only round the building (metres), the rest the yard's own grass
    if pr:
        lo, hi = scale_pt(pr[0], pr[1]), scale_pt(pr[2], pr[3])
    for v in bm.verts:
        if pr:
            v.co.x = lo[0] if v.co.x < 0 else hi[0]
            v.co.y = lo[1] if v.co.y < 0 else hi[1]
        else:
            v.co.x *= 2 * a
            v.co.y *= 2 * a
        v.co.z = (v.co.z + 0.5) * h - h + 0.001
    if kind == "rock":                 # the Acropolis: a deeper slab of rock
        for v in bm.verts:
            v.co.z = v.co.z * 3.0 + 0.36
    mats = {"grass": lambda: grass(), "lawn_sq": lambda: grass("lawn", col=(75, 100, 32), dark=(66, 90, 28),
                                                               light=(84, 108, 37)),
            "cobble": lambda: courses("cobble", (190, 176, 150), (150, 136, 112), rows=1.0, wear=(210, 198, 176),
                                      dirt=0.1),
            "gravel": lambda: painted("gravel", (172, 166, 150), wear=(186, 180, 164), dirt=0.1, bump=0.15, scale=6.0),
            "rock": lambda: painted("rock", (150, 140, 124), wear=(178, 168, 148), top=(168, 160, 142), scale=2.0,
                                    bump=0.4, streaks=0.35, moss=(120, 128, 92), moss_k=0.35),
            "water": lambda: painted("water", (62, 118, 150), rough=0.15, wear=(96, 150, 176), spec=0.7, dirt=0.0,
                                     bump=0.15, scale=3.0)}
    ob = mesh_ob("plinth", bm, mats[kind]())
    bv = ob.modifiers.new("bevel", "BEVEL")
    bv.width = 0.12
    bv.segments = 3
    return ob


# ------------------------------------------------------------------------------------------------ camera, light
def setup(frame):
    """hcc.py's setup(): the camera, the sun, the sky, the shadow-catching ground. frame = (x0, y0, x1, y1) in game px
    from the footprint's middle."""
    cam_d = bpy.data.cameras.new("cam")
    cam_d.type = "ORTHO"
    cam_d.sensor_fit = "HORIZONTAL"
    w, h = frame[2] - frame[0], frame[3] - frame[1]
    cam_d.ortho_scale = w / 10.0
    cam = bpy.data.objects.new("cam", cam_d)
    link(cam)
    el, az = math.radians(EL), math.radians(-45)
    fwd = -Vector((math.cos(el) * math.cos(az), math.cos(el) * math.sin(az), math.sin(el)))
    cam.rotation_euler = fwd.to_track_quat("-Z", "Y").to_euler()
    cx, cy = (frame[0] + frame[2]) / 2, (frame[1] + frame[3]) / 2
    X = (cx / SX + cy / SY) / 2
    Y = (cx / SX - cy / SY) / 2
    cam.location = Vector((X, Y, 0)) - fwd * 60
    cam_d.clip_end = 200
    SC.camera = cam
    sc = SC
    sc.render.resolution_x = int(round(w * K))
    sc.render.resolution_y = int(round(h * K))
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.cycles.samples = int(os.environ.get("LM_SAMPLES", 96))
    sc.cycles.use_denoising = True
    sc.cycles.seed = 7
    sc.cycles.max_bounces = 6
    sc.cycles.sample_clamp_indirect = 4.0
    sun_d = bpy.data.lights.new("sun", "SUN")
    sun_d.energy = 4.8
    sun_d.angle = math.radians(14)
    sun_d.color = (1.0, 0.95, 0.86)
    sun = bpy.data.objects.new("sun", sun_d)
    link(sun)
    to_sun = Vector((-0.85, -0.62, 1.55)).normalized()
    sun.rotation_euler = (-to_sun).to_track_quat("-Z", "Y").to_euler()
    world = bpy.data.worlds.new("w")
    sc.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
    bg.inputs[1].default_value = 0.85
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    rmp = nt.nodes.new("ShaderNodeValToRGB")
    e = rmp.color_ramp.elements
    e[0].position, e[0].color = 0.42, (0.16, 0.15, 0.15, 1)
    e[1].position, e[1].color = 0.9, (0.9, 0.95, 1.05, 1)
    e2 = e.new(0.52)
    e2.color = (0.55, 0.6, 0.68, 1)
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs[1].default_value, mr.inputs[2].default_value = -1.0, 1.0
    nt.links.new(sep.outputs["Z"], mr.inputs[0])
    nt.links.new(mr.outputs[0], rmp.inputs[0])
    dot = nt.nodes.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    nt.links.new(tc.outputs["Generated"], dot.inputs[0])
    dot.inputs[1].default_value = (-0.81, -0.59, 0.0)
    side = nt.nodes.new("ShaderNodeMapRange")
    side.inputs[1].default_value, side.inputs[2].default_value = -1.0, 1.0
    side.inputs[3].default_value, side.inputs[4].default_value = 0.3, 1.6
    nt.links.new(dot.outputs["Value"], side.inputs[0])
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs[0].default_value = 1.0
    nt.links.new(rmp.outputs[0], mul.inputs[6])
    nt.links.new(side.outputs[0], mul.inputs[7])
    nt.links.new(mul.outputs[2], bg.inputs[0])
    bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, -0.17))
    g = bpy.context.active_object
    g.name = "ground"
    g.is_shadow_catcher = True
    g.visible_glossy = False
    g.visible_diffuse = False
    return cam


def scr(v):
    """Game px (from the footprint's middle) of a world point."""
    return (SX * (v[0] + v[1]), SY * (v[0] - v[1]) - SZ * v[2])


def frame_of(objs):
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    xs, ys = [], []
    for o in objs:
        ev = o.evaluated_get(dg)
        for c in ev.bound_box:
            x, y = scr(ev.matrix_world @ Vector(c))
            xs.append(x)
            ys.append(y)
    half = SIZE + 4
    return (min(-half, min(xs) - 4), min(ys) - 6, max(half, max(xs) + 4), max(SIZE / 2 + 6, max(ys) + 4))


def render(path):
    SC.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


def main():
    styled = MODE != "plain"
    solids = MODEL["styled"] if styled and MODEL.get("styled") else MODEL["plain"]
    objs, xf, s = build(solids, styled)
    if styled and "detail" in OPTS:       # the hand-modelled parts (detail.py): arcades, roofs, domes, towers
        import types
        sys.path.insert(0, str(HERE))
        import detail
        objs += detail.build(NAME, types.SimpleNamespace(**globals()), xf, s, OPTS)
    extra = []
    if styled:
        extra.append(plinth(OPTS.get("ground", "grass")))
    fr = frame_of(objs + extra)
    if MODE == "shadow":                # the sun (to_sun in setup) throws ~0.95 game px right per px of height
        tall = SIZE / 2 - fr[1]
        fr = (fr[0], fr[1], fr[2] + tall * 1.1 + 8, fr[3] + tall * 0.2 + 8)
    fr = tuple(math.floor(v) if i < 2 else math.ceil(v) for i, v in enumerate(fr))
    setup(fr)
    info = dict(name=NAME, size=SIZE, k=K, frame_from_middle=fr,
                frame_from_origin=[fr[0], fr[1] + SIZE / 2, fr[2], fr[3] + SIZE / 2], scale_wu_per_m=s)
    if MODE == "plain":
        render(OUT / "plain.png")
    elif MODE == "shadow":
        for o in objs:
            o.visible_camera = False
        for o in extra:                     # the ground slab out altogether: as a shadow-less blocker of sky light
            o.hide_render = True            # it left a grey square on the shadow catcher, which shows round the
        render(OUT / "shadow-wide.png")     # Classic paint's slightly smaller slab
    else:
        render(OUT / "styled.png")
        bpy.data.objects["ground"].hide_render = True
        render(OUT / "alone.png")
        bpy.data.objects["ground"].hide_render = False
        for o in objs + extra:
            o.visible_camera = False
        for o in extra:                     # the ground slab is not part of the shadow: what the yard shows round
            o.visible_shadow = False        # the picture is the model's shadow falling past it
        render(OUT / "shadow.png")
    (OUT / f"frame-{MODE}.json").write_text(json.dumps(info, indent=1))
    print("DONE", NAME, MODE, info)


main()
