"""common3d.py — Shared camera, Cycles CUDA render setup, PBR Frostmaw materials,
strictly watertight geometry builders, mesh auditing, and GLB export for Frostmaw 3D defences.

Camera & Scale (matching look3d.py / cannon3d.py / sniper3d.py / tesla3d.py / walls):
  - Orthographic camera, bearing 45.0 deg, elevation EL = 30.0 deg (game's exact 2:1 dimetric ground).
  - Sun from upper-left: bearing 112.0 deg, elevation 46.0 deg (matching look3d.py SUN = (112, 46)).
  - No dark outlines (owner decision 30 Oct 2026).
  - Scale: S2 = 75.0 px/unit at @2x (PPU = 150.0 px/unit at @4x, 37.5 px/unit at 1x).
    - 1 game tile diamond = 80 px wide at @2x (40 px at 1x) -> half-diagonal = 40/75 = 0.5333 BU.
    - 2x2 tower footprint (Cannon/Tesla) ~ 132-140 px wide at @2x -> half-diagonal ~ 0.88-0.93 BU.
"""
import json
import math
from pathlib import Path

import bmesh
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Euler, Matrix, Vector, noise

EL = 30.0          # Game's 2:1 dimetric ground camera elevation (Cannon, Sniper, Tesla, Walls)
BEARING = 45.0     # Viewer sits at bearing 45 (+X, +Y) looking toward origin
SUN = (112.0, 46.0)
S2 = 75.0          # px per Blender unit at @2x
PPU = 2.0 * S2     # 150.0 px per Blender unit at @4x


def bear(b_deg, d=1.0, z=0.0):
    """Point distance d out at ground bearing b_deg (0=+Y down-right, 45=viewer, 90=+X down-left,
    135=screen-left, 225=away, 315=screen-right), height z."""
    r = math.radians(b_deg)
    return Vector((d * math.sin(r), d * math.cos(r), z))


def srgb(r, g, b, a=1.0):
    """0-255 sRGB to linear RGBA."""
    def f(c):
        c /= 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (f(r), f(g), f(b), a)


def diag(x, y, z):
    return Matrix(((x, 0, 0, 0), (0, y, 0, 0), (0, 0, z, 0), (0, 0, 0, 1)))


# ======================================================================================
# SCENE / CYCLES CUDA / CAMERA / LIGHTING
# ======================================================================================
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy.context.scene


def setup_cycles_cuda(samples=36, max_bounces=8, transparent=True):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'GPU'

    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'CUDA'
    prefs.get_devices()
    found = False
    for d in prefs.devices:
        if d.type == 'CUDA':
            d.use = True
            found = True
        else:
            d.use = False
    if not found:
        raise RuntimeError("No CUDA GPU device found! Refusing CPU fallback.")

    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.02
    sc.cycles.use_denoising = True
    sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    sc.cycles.max_bounces = max_bounces
    sc.cycles.diffuse_bounces = 3
    sc.cycles.glossy_bounces = 4
    sc.cycles.transmission_bounces = 6
    sc.cycles.transparent_max_bounces = 16
    sc.cycles.volume_bounces = 0
    sc.cycles.sample_clamp_indirect = 5.0
    sc.cycles.seed = 7
    sc.cycles.use_animated_seed = False

    sc.render.resolution_percentage = 100
    sc.render.pixel_aspect_x = 1.0
    sc.render.pixel_aspect_y = 1.0
    sc.render.film_transparent = transparent
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA' if transparent else 'RGB'
    sc.render.image_settings.color_depth = '8'
    sc.render.filter_size = 1.25

    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.view_settings.exposure = 0.0
    return sc


def setup_camera_and_lights(el=EL, bearing=BEARING, sun_energy=4.4, sky_energy=0.88,
                            rim_energy=1.15, shadow_catcher=False):
    sc = bpy.context.scene

    # Camera
    cam_d = bpy.data.cameras.new("Cam")
    cam_d.type = 'ORTHO'
    cam_d.sensor_fit = 'HORIZONTAL'
    cam_d.ortho_scale = 4.0
    cam_d.clip_start = 0.05
    cam_d.clip_end = 80.0
    cam = bpy.data.objects.new("Cam", cam_d)
    sc.collection.objects.link(cam)
    sc.camera = cam

    view = bear(bearing, math.cos(math.radians(el)), math.sin(math.radians(el))).normalized()
    cam.location = Vector((0.0, 0.0, 0.8)) + view * 24.0
    cam.rotation_euler = (-view).to_track_quat('-Z', 'Y').to_euler()

    # Key sun (upper-left, matching look3d.py SUN = (112, 46))
    sun_d = bpy.data.lights.new("Sun", 'SUN')
    sun_d.energy = sun_energy
    sun_d.angle = math.radians(11.0)
    sun_d.color = (1.0, 0.96, 0.90)
    sun = bpy.data.objects.new("Sun", sun_d)
    sc.collection.objects.link(sun)
    frm = bear(SUN[0], math.cos(math.radians(SUN[1])), math.sin(math.radians(SUN[1]))).normalized()
    sun.rotation_euler = (-frm).to_track_quat('-Z', 'Y').to_euler()

    # Subtle cool rim light from back-right so dark iron & ice edges separate cleanly
    rim_d = bpy.data.lights.new("RimSun", 'SUN')
    rim_d.energy = rim_energy
    rim_d.angle = math.radians(18.0)
    rim_d.color = (0.72, 0.88, 1.0)
    rim = bpy.data.objects.new("RimSun", rim_d)
    sc.collection.objects.link(rim)
    frm2 = bear(295.0, math.cos(math.radians(34.0)), math.sin(math.radians(34.0))).normalized()
    rim.rotation_euler = (-frm2).to_track_quat('-Z', 'Y').to_euler()

    # Studio gradient sky matching hcc.py (darker ground bounce, bright sky overhead, brighter on sun side)
    world = bpy.data.worlds.new("StudioSky")
    sc.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    bg.inputs["Strength"].default_value = sky_energy

    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])

    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = -1.0
    mr.inputs["From Max"].default_value = 1.0
    nt.links.new(sep.outputs["Z"], mr.inputs["Value"])

    rmp = nt.nodes.new("ShaderNodeValToRGB")
    el_r = rmp.color_ramp.elements
    el_r[0].position, el_r[0].color = 0.38, (0.14, 0.16, 0.20, 1.0)
    el_r[1].position, el_r[1].color = 0.88, (0.86, 0.93, 1.02, 1.0)
    emid = el_r.new(0.52)
    emid.color = (0.50, 0.58, 0.68, 1.0)
    nt.links.new(mr.outputs["Result"], rmp.inputs["Fac"])

    # Brighter toward sun side (bearing 112)
    sdir = bear(SUN[0]).normalized()
    dot = nt.nodes.new("ShaderNodeVectorMath")
    dot.operation = 'DOT_PRODUCT'
    dot.inputs[1].default_value = (sdir.x, sdir.y, 0.0)
    nt.links.new(tc.outputs["Generated"], dot.inputs[0])

    side = nt.nodes.new("ShaderNodeMapRange")
    side.inputs["From Min"].default_value = -1.0
    side.inputs["From Max"].default_value = 1.0
    side.inputs["To Min"].default_value = 0.45
    side.inputs["To Max"].default_value = 1.45
    nt.links.new(dot.outputs["Value"], side.inputs["Value"])

    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = 'RGBA'
    mul.blend_type = 'MULTIPLY'
    mul.inputs["Factor"].default_value = 1.0
    nt.links.new(rmp.outputs["Color"], mul.inputs[6])
    nt.links.new(side.outputs["Result"], mul.inputs[7])
    nt.links.new(mul.outputs[2], bg.inputs["Color"])

    if shadow_catcher:
        bpy.ops.mesh.primitive_plane_add(size=40.0, location=(0.0, 0.0, 0.0))
        g = bpy.context.active_object
        g.name = "_shadow_ground"
        g.is_shadow_catcher = True
        g.visible_glossy = False
        g.visible_diffuse = False

    return cam


def frame_game(cam, w, h, gx, gy, at=(0.0, 0.0, 0.0), ppu=PPU, el=EL, bearing=BEARING):
    """Set orthographic camera to exact game pixel scale ppu (px/BU), placing world point `at`
    at pixel (gx, gy) on a (w x h) canvas."""
    sc = bpy.context.scene
    sc.render.resolution_x = int(w)
    sc.render.resolution_y = int(h)
    view = bear(bearing, math.cos(math.radians(el)), math.sin(math.radians(el))).normalized()
    cam.location = Vector(at) + view * 24.0
    cam.rotation_euler = (-view).to_track_quat('-Z', 'Y').to_euler()
    cam.data.sensor_fit = 'HORIZONTAL'
    cam.data.ortho_scale = float(w) / float(ppu)
    cam.data.shift_x = 0.0
    cam.data.shift_y = 0.0
    for _ in range(4):
        bpy.context.view_layer.update()
        p = world_to_camera_view(sc, cam, Vector(at))
        cam.data.shift_x += (p.x * w - gx) / w
        cam.data.shift_y -= ((1.0 - p.y) * h - gy) / w
    bpy.context.view_layer.update()
    p = world_to_camera_view(sc, cam, Vector(at))
    return [round(p.x * w, 3), round((1.0 - p.y) * h, 3)]


def set_turntable_camera(cam, angle_deg, target=(0.0, 0.0, 0.7), ortho_scale=3.2, el=EL, res=512):
    sc = bpy.context.scene
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    cam.data.sensor_fit = 'HORIZONTAL'
    cam.data.ortho_scale = ortho_scale
    cam.data.shift_x = 0.0
    cam.data.shift_y = 0.0
    b = BEARING + angle_deg
    view = bear(b, math.cos(math.radians(el)), math.sin(math.radians(el))).normalized()
    cam.location = Vector(target) + view * 24.0
    cam.rotation_euler = (-view).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.view_layer.update()


def render_to(path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    bpy.context.scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


# ======================================================================================
# MATERIAL BUILDER (CYCLES PBR — MODERN BUILDING SATURATION 20-60%, WEATHERED)
# ======================================================================================
class MatBuilder:
    def __init__(self, name):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.nt = self.m.node_tree
        self.nt.nodes.clear()
        self.out = self.n("ShaderNodeOutputMaterial")
        self.bsdf = self.n("ShaderNodeBsdfPrincipled")
        self.link(self.bsdf.outputs[0], self.out.inputs["Surface"])

    def n(self, kind, **props):
        nd = self.nt.nodes.new(kind)
        for k, v in props.items():
            setattr(nd, k, v)
        return nd

    def link(self, a, b):
        self.nt.links.new(a, b)

    def coords(self, scale=(1, 1, 1), loc=(0, 0, 0)):
        tc = self.n("ShaderNodeTexCoord")
        mp = self.n("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = scale
        mp.inputs["Location"].default_value = loc
        self.link(tc.outputs["Object"], mp.inputs["Vector"])
        return mp.outputs[0]

    def noise(self, vec, scale, detail=5.0, rough=0.58, dist=0.0):
        nz = self.n("ShaderNodeTexNoise")
        nz.inputs["Scale"].default_value = scale
        nz.inputs["Detail"].default_value = detail
        nz.inputs["Roughness"].default_value = rough
        nz.inputs["Distortion"].default_value = dist
        self.link(vec, nz.inputs["Vector"])
        return nz.outputs["Fac"]

    def voronoi(self, vec, scale, feature='DISTANCE_TO_EDGE'):
        v = self.n("ShaderNodeTexVoronoi", feature=feature)
        v.inputs["Scale"].default_value = scale
        self.link(vec, v.inputs["Vector"])
        return v.outputs["Distance"]

    def ramp(self, fac, stops):
        r = self.n("ShaderNodeValToRGB")
        el = r.color_ramp.elements
        el[0].position, el[0].color = stops[0]
        el[1].position, el[1].color = stops[-1]
        for pos, col in stops[1:-1]:
            e = el.new(pos)
            e.color = col
        self.link(fac, r.inputs["Fac"])
        return r.outputs["Color"]

    def mix(self, a, b, fac, blend='MIX'):
        m = self.n("ShaderNodeMix", data_type='RGBA', blend_type=blend)
        if isinstance(fac, (int, float)):
            m.inputs["Factor"].default_value = fac
        else:
            self.link(fac, m.inputs["Factor"])
        for idx, v in ((6, a), (7, b)):
            if isinstance(v, tuple):
                m.inputs[idx].default_value = v
            else:
                self.link(v, m.inputs[idx])
        return m.outputs[2]

    def add_ao_and_wear(self, col, ao_dist=0.25, ao_dark=0.50, edge_bright=0.14):
        ao = self.n("ShaderNodeAmbientOcclusion", samples=12)
        ao.inputs["Distance"].default_value = ao_dist
        ao_col = self.ramp(ao.outputs["AO"], [(0.0, (ao_dark, ao_dark * 0.96, ao_dark * 1.02, 1.0)),
                                              (1.0, (1.0, 1.0, 1.0, 1.0))])
        out = self.mix(col, ao_col, 1.0, 'MULTIPLY')
        if edge_bright > 0:
            geo = self.n("ShaderNodeNewGeometry")
            pt = self.ramp(geo.outputs["Pointiness"], [(0.48, (0, 0, 0, 1)), (0.56, (1, 1, 1, 1))])
            out = self.mix(out, (1.0, 1.0, 1.0, 1.0), self.math_mul(pt, edge_bright), 'MIX')
        return out

    def math_mul(self, a, b):
        m = self.n("ShaderNodeMath", operation='MULTIPLY')
        if isinstance(a, (int, float)):
            m.inputs[0].default_value = a
        else:
            self.link(a, m.inputs[0])
        if isinstance(b, (int, float)):
            m.inputs[1].default_value = b
        else:
            self.link(b, m.inputs[1])
        return m.outputs[0]

    def bump(self, height, strength=0.18, dist=0.015):
        b = self.n("ShaderNodeBump")
        b.inputs["Strength"].default_value = strength
        b.inputs["Distance"].default_value = dist
        self.link(height, b.inputs["Height"])
        self.link(b.outputs["Normal"], self.bsdf.inputs["Normal"])


def make_frost_materials():
    """Shared weathered Frostmaw tribe PBR materials (20-60% saturation range)."""
    mats = {}

    # 1. Heavy Dark Timber (frame, A-frame stanchions, throwing arm — rich weathered cedar/oak)
    b = MatBuilder("MatTimberDark")
    vc = b.coords(scale=(1.2, 1.2, 6.5))
    grain = b.noise(vc, 5.0, detail=8.0, rough=0.68, dist=0.55)
    col = b.ramp(grain, [
        (0.22, srgb(58, 30, 16)),
        (0.52, srgb(98, 54, 28)),
        (0.78, srgb(134, 76, 38)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.25, ao_dark=0.36, edge_bright=0.11)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.68
    b.bump(grain, strength=0.30, dist=0.014)
    mats["timber"] = b.m

    # 2. Lighter Warm Crate / Basket Wood
    b = MatBuilder("MatWoodWarm")
    vc = b.coords(scale=(4.0, 1.5, 4.5))
    grain = b.noise(vc, 6.0, detail=7.0, rough=0.65, dist=0.40)
    col = b.ramp(grain, [
        (0.22, srgb(102, 58, 26)),
        (0.55, srgb(154, 96, 44)),
        (0.82, srgb(188, 126, 62)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.20, ao_dark=0.40, edge_bright=0.09)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.64
    b.bump(grain, strength=0.26, dist=0.012)
    mats["crate_wood"] = b.m

    # 3. Woven Wicker Basket (rich warm brown woven reeds with strong shadow grooves)
    b = MatBuilder("MatWicker")
    vc = b.coords(scale=(9.0, 9.0, 9.0))
    wv = b.n("ShaderNodeTexWave", wave_type='BANDS', bands_direction='Z')
    wv.inputs["Scale"].default_value = 7.0
    wv.inputs["Distortion"].default_value = 2.2
    b.link(vc, wv.inputs["Vector"])
    nz = b.noise(vc, 9.0, detail=6.0, rough=0.62)
    col = b.ramp(wv.outputs["Fac"], [
        (0.18, srgb(76, 40, 18)),
        (0.55, srgb(138, 80, 36)),
        (0.88, srgb(178, 114, 56)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.18, ao_dark=0.36, edge_bright=0.08)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.70
    b.bump(b.mix(wv.outputs["Fac"], nz, 0.35), strength=0.38, dist=0.015)
    mats["wicker"] = b.m

    # 4. Braided Hemp Torsion Rope
    b = MatBuilder("MatRope")
    vc = b.coords(scale=(6.5, 6.5, 6.5))
    wv = b.n("ShaderNodeTexWave", wave_type='BANDS', bands_direction='DIAGONAL')
    wv.inputs["Scale"].default_value = 10.0
    wv.inputs["Distortion"].default_value = 1.8
    b.link(vc, wv.inputs["Vector"])
    col = b.ramp(wv.outputs["Fac"], [
        (0.20, srgb(122, 86, 48)),
        (0.55, srgb(176, 134, 82)),
        (0.85, srgb(208, 168, 112)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.16, ao_dark=0.40, edge_bright=0.06)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.82
    b.bump(wv.outputs["Fac"], strength=0.40, dist=0.014)
    mats["rope"] = b.m

    # 5. Forged Dark Blue-Grey Siege Iron (menacing, hammered, crisp metallic sheen)
    b = MatBuilder("MatForgedIron")
    vc = b.coords(scale=(3.5, 3.5, 3.5))
    ham = b.noise(vc, 9.0, detail=6.0, rough=0.65)
    col = b.ramp(ham, [
        (0.22, srgb(32, 36, 48)),
        (0.55, srgb(56, 62, 78)),
        (0.85, srgb(90, 98, 118)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.20, ao_dark=0.32, edge_bright=0.26)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Metallic"].default_value = 0.90
    rgh = b.ramp(ham, [(0.2, (0.26, 0.26, 0.26, 1)), (0.8, (0.46, 0.46, 0.46, 1))])
    b.link(rgh, b.bsdf.inputs["Roughness"])
    b.bump(ham, strength=0.18, dist=0.008)
    mats["iron"] = b.m

    # 6. Bright Rivet / Steel Trim
    b = MatBuilder("MatSteelTrim")
    vc = b.coords(scale=(4.0, 4.0, 4.0))
    nz = b.noise(vc, 10.0, detail=5.0, rough=0.6)
    col = b.ramp(nz, [(0.2, srgb(112, 118, 136)), (0.8, srgb(168, 176, 196))])
    col = b.add_ao_and_wear(col, ao_dist=0.14, ao_dark=0.40, edge_bright=0.22)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Metallic"].default_value = 0.92
    b.bsdf.inputs["Roughness"].default_value = 0.26
    b.bump(nz, strength=0.08, dist=0.005)
    mats["steel"] = b.m

    # 7. Ivory / Bone Tusk
    b = MatBuilder("MatBoneTusk")
    vc = b.coords(scale=(2.0, 2.0, 6.0))
    nz = b.noise(vc, 6.0, detail=5.0, rough=0.55)
    col = b.ramp(nz, [
        (0.25, srgb(154, 124, 86)),
        (0.55, srgb(198, 172, 130)),
        (0.85, srgb(224, 204, 168)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.18, ao_dark=0.44, edge_bright=0.07)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.48
    b.bump(nz, strength=0.14, dist=0.006)
    mats["bone"] = b.m

    # 8. Thick Brown Frostmaw Fur Pelt
    b = MatBuilder("MatFur")
    vc = b.coords(scale=(5.0, 5.0, 16.0))
    nz = b.noise(vc, 12.0, detail=8.0, rough=0.75)
    col = b.ramp(nz, [
        (0.22, srgb(56, 30, 14)),
        (0.55, srgb(104, 58, 28)),
        (0.85, srgb(142, 84, 44)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.20, ao_dark=0.34, edge_bright=0.05)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.90
    b.bump(nz, strength=0.48, dist=0.018)
    mats["fur"] = b.m

    # 9. Packed Snow (rich cool blue-grey shadows, zero blown-out clipping, granular packed texture)
    b = MatBuilder("MatSnow")
    vc = b.coords(scale=(6.0, 6.0, 6.0))
    nz = b.noise(vc, 10.0, detail=7.0, rough=0.68)
    col = b.ramp(nz, [
        (0.22, srgb(154, 174, 202)),
        (0.58, srgb(196, 210, 228)),
        (0.88, srgb(220, 230, 242)),
    ])
    col = b.add_ao_and_wear(col, ao_dist=0.22, ao_dark=0.56, edge_bright=0.04)
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.72
    b.bsdf.inputs["Subsurface Weight"].default_value = 0.14
    b.bsdf.inputs["Subsurface Scale"].default_value = 0.035
    b.bump(nz, strength=0.28, dist=0.015)
    mats["snow"] = b.m

    # 10. Glacier Ice Crystal (crisp faceted glacial blue, 46-58% sat, strong facet contrast)
    b = MatBuilder("MatIceCrystal")
    vc = b.coords(scale=(3.5, 3.5, 3.5))
    nz = b.noise(vc, 6.0, detail=5.0, rough=0.55)
    lw = b.n("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.38
    col = b.ramp(nz, [
        (0.18, srgb(44, 108, 172)),
        (0.55, srgb(82, 156, 210)),
        (0.85, srgb(148, 202, 236)),
    ])
    col = b.mix(col, srgb(220, 240, 252), b.math_mul(lw.outputs["Facing"], 0.60))
    b.link(col, b.bsdf.inputs["Base Color"])
    b.bsdf.inputs["Roughness"].default_value = 0.14
    b.bsdf.inputs["IOR"].default_value = 1.31
    b.bsdf.inputs["Coat Weight"].default_value = 0.75
    b.bsdf.inputs["Coat Roughness"].default_value = 0.06
    b.bsdf.inputs["Emission Color"].default_value = srgb(96, 174, 224)
    b.bsdf.inputs["Emission Strength"].default_value = 0.28
    b.bump(nz, strength=0.08, dist=0.006)
    mats["ice_crystal"] = b.m

    # 11. Glacier Ice Core Slit (Tier 3 siege grate frost-core glow, subtle cold blue)
    b = MatBuilder("MatFrostGlow")
    b.bsdf.inputs["Base Color"].default_value = srgb(138, 204, 240)
    b.bsdf.inputs["Roughness"].default_value = 0.15
    b.bsdf.inputs["Emission Color"].default_value = srgb(112, 192, 240)
    b.bsdf.inputs["Emission Strength"].default_value = 1.35
    mats["frost_glow"] = b.m

    return mats


# ======================================================================================
# STRICTLY WATERTIGHT GEOMETRY PRIMITIVES
# ======================================================================================
def finalize_mesh(bm, name, mats, parent=None, smooth=True, sharp_deg=38.0):
    """Recalculate outward normals, remove doubles, convert to Blender object."""
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        try:
            me.set_sharp_from_angle(angle=math.radians(sharp_deg))
        except Exception:
            pass
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if parent is not None:
        ob.parent = parent
    return ob


def add_sub_bm(dst, sub, mat_world=Matrix(), mat_idx=0):
    """Merge a watertight sub-bmesh into dst with world transform and material slot."""
    bmesh.ops.recalc_face_normals(sub, faces=sub.faces)
    me = bpy.data.meshes.new("_tmp_sub")
    sub.to_mesh(me)
    sub.free()
    me.transform(mat_world)
    for p in me.polygons:
        p.material_index = mat_idx
    dst.from_mesh(me)
    bpy.data.meshes.remove(me)


def add_rbox(bm, size, mat_world=Matrix(), bevel=0.02, segs=2, taper_x=1.0, taper_y=1.0,
             mat_idx=0, base_z0=True):
    """Watertight bevelled box (centered in X/Y; base at Z=0 if base_z0 else centered)."""
    sub = bmesh.new()
    bmesh.ops.create_cube(sub, size=1.0)
    for v in sub.verts:
        if base_z0:
            v.co.z += 0.5
        if v.co.z > (0.5 if base_z0 else 0.0):
            v.co.x *= taper_x
            v.co.y *= taper_y
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if bevel > 0:
        b = min(bevel, min(size) * 0.35)
        bmesh.ops.bevel(sub, geom=list(sub.edges), offset=b, segments=segs,
                        affect='EDGES', profile=0.5, clamp_overlap=True)
    add_sub_bm(bm, sub, mat_world, mat_idx)


def add_cyl(bm, r1, depth, mat_world=Matrix(), r2=None, segs=24, bevel=0.0, mat_idx=0):
    """Watertight capped cylinder/frustum centered along local Z."""
    sub = bmesh.new()
    bmesh.ops.create_cone(
        sub, cap_ends=True, cap_tris=False, segments=segs,
        radius1=r1, radius2=r1 if r2 is None else r2, depth=depth, matrix=Matrix()
    )
    if bevel > 0:
        cap_edges = [e for e in sub.edges if len(e.link_faces) == 2 and
                     abs(e.link_faces[0].normal.dot(e.link_faces[1].normal)) < 0.5]
        if cap_edges:
            bmesh.ops.bevel(sub, geom=cap_edges, offset=min(bevel, r1 * 0.3, depth * 0.25),
                            segments=2, affect='EDGES', profile=0.5, clamp_overlap=True)
    add_sub_bm(bm, sub, mat_world, mat_idx)


def add_sphere(bm, center, radius, scale=(1, 1, 1), u_segs=20, v_segs=12,
               wobble_amp=0.0, wobble_scale=3.0, seed=0.0, mat_idx=0):
    """Watertight sphere (optionally displaced smoothly for snowballs / snow caps)."""
    sub = bmesh.new()
    bmesh.ops.create_uvsphere(sub, u_segments=u_segs, v_segments=v_segs, radius=radius)
    off = Vector((seed * 5.13, seed * 2.71, seed * 8.37))
    for v in sub.verts:
        p = v.co.copy()
        if wobble_amp > 0:
            n = p.normalized() if p.length > 1e-6 else Vector((0, 0, 1))
            d = noise.noise(p * wobble_scale + off)
            p += n * (d * wobble_amp)
        v.co = Vector((p.x * scale[0], p.y * scale[1], p.z * scale[2]))
    add_sub_bm(bm, sub, Matrix.Translation(Vector(center)), mat_idx)


def add_tube(bm, pts, radii, sides=14, flat=1.0, mat_idx=0):
    """Strictly watertight capped tube swept along pts (parallel-transported frames)."""
    pts = [Vector(p) for p in pts]
    tans = []
    for i in range(len(pts)):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, len(pts) - 1)]
        d = b - a
        tans.append(d.normalized() if d.length > 1e-6 else Vector((0, 0, 1)))
    up = Vector((0, 0, 1)) if abs(tans[0].z) < 0.9 else Vector((1, 0, 0))
    nrm = tans[0].cross(up).normalized()
    sub = bmesh.new()
    rings = []
    for i, (p, t) in enumerate(zip(pts, tans)):
        if i:
            cand = nrm - t * nrm.dot(t)
            if cand.length > 1e-6:
                nrm = cand.normalized()
        bi = t.cross(nrm).normalized()
        r = max(radii[i], 0.0025)
        rings.append([sub.verts.new(
            p + r * (math.cos(2 * math.pi * j / sides) * nrm * flat +
                     math.sin(2 * math.pi * j / sides) * bi)
        ) for j in range(sides)])
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        for j in range(sides):
            sub.faces.new((a[j], a[(j + 1) % sides], b[(j + 1) % sides], b[j]))
    sub.faces.new(list(reversed(rings[0])))
    sub.faces.new(rings[-1])
    add_sub_bm(bm, sub, Matrix(), mat_idx)


def add_torus_ring(bm, major_r, minor_r, mat_world=Matrix(), maj_segs=28, min_segs=12,
                   twist_amp=0.0, twist_freq=10, mat_idx=0):
    """Watertight torus ring (optionally braided/ribbed for rope coils)."""
    sub = bmesh.new()
    rings = []
    for i in range(maj_segs):
        th = 2.0 * math.pi * i / maj_segs
        ca, sa = math.cos(th), math.sin(th)
        ring = []
        for j in range(min_segs):
            ph = 2.0 * math.pi * j / min_segs
            r_loc = minor_r
            if twist_amp > 0:
                r_loc *= (1.0 + twist_amp * math.sin(twist_freq * th + 2.0 * ph))
            rr = major_r + r_loc * math.cos(ph)
            zz = r_loc * math.sin(ph)
            ring.append(sub.verts.new((rr * ca, rr * sa, zz)))
        rings.append(ring)
    for i in range(maj_segs):
        a, b = rings[i], rings[(i + 1) % maj_segs]
        for j in range(min_segs):
            sub.faces.new((a[j], b[j], b[(j + 1) % min_segs], a[(j + 1) % min_segs]))
    add_sub_bm(bm, sub, mat_world, mat_idx)


def add_crystal_spike(bm, base_r, height, mat_world=Matrix(), sides=6,
                      mid_frac=0.58, mid_scale=0.82, asym=0.14, seed=1, mat_idx=0):
    """Watertight faceted glacier crystal spire (Krampus style: sharp bevelled facets,
    slight organic asymmetry, flat capped base, razor point at tip)."""
    import random
    rng = random.Random(seed)
    sub = bmesh.new()
    ang_base = [2.0 * math.pi * i / sides + rng.uniform(-0.12, 0.12) for i in range(sides)]
    rad_scale = [1.0 + rng.uniform(-asym, asym) for _ in range(sides)]

    # Base ring at z = 0
    r0 = [sub.verts.new((base_r * rad_scale[i] * math.cos(ang_base[i]),
                         base_r * rad_scale[i] * math.sin(ang_base[i]), 0.0)) for i in range(sides)]
    # Mid shoulder ring
    r1 = [sub.verts.new((base_r * mid_scale * rad_scale[i] * math.cos(ang_base[i] + 0.05),
                         base_r * mid_scale * rad_scale[i] * math.sin(ang_base[i] + 0.05),
                         height * mid_frac)) for i in range(sides)]
    # Tip apex
    tip = sub.verts.new((rng.uniform(-base_r * 0.08, base_r * 0.08),
                         rng.uniform(-base_r * 0.08, base_r * 0.08), height))
    # Cap bottom
    sub.faces.new(list(reversed(r0)))
    for i in range(sides):
        ni = (i + 1) % sides
        sub.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
        sub.faces.new((r1[i], r1[ni], tip))
    add_sub_bm(bm, sub, mat_world, mat_idx)


def add_rivets(bm, points_normals, r=0.026, mat_idx=0):
    """Watertight flattened dome rivets embedded into a surface."""
    for c, n in points_normals:
        nv = Vector(n).normalized()
        q = Vector((0, 0, 1)).rotation_difference(nv)
        m = Matrix.Translation(Vector(c) - nv * (r * 0.25)) @ q.to_matrix().to_4x4() @ diag(r, r, r * 0.65)
        sub = bmesh.new()
        bmesh.ops.create_uvsphere(sub, u_segments=10, v_segments=6, radius=1.0)
        add_sub_bm(bm, sub, m, mat_idx)


def bezier_pts(p0, p1, p2, p3, n=12):
    p0, p1, p2, p3 = map(Vector, (p0, p1, p2, p3))
    return [((1 - t) ** 3) * p0 + 3 * ((1 - t) ** 2) * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3
            for t in (i / (n - 1) for i in range(n))]


# ======================================================================================
# WATERTIGHT AUDIT & EXPORT
# ======================================================================================
def audit_watertight(objs):
    """Audit all mesh objects for watertightness. Returns dict with totals and per-object breakdown."""
    total = dict(objects=0, verts=0, faces=0, non_manifold_edges=0, boundary_edges=0,
                 loose_verts=0, loose_edges=0, components=0, watertight=True,
                 bbox_min=[1e9, 1e9, 1e9], bbox_max=[-1e9, -1e9, -1e9])
    per_obj = []
    bpy.context.view_layer.update()
    for o in objs:
        if o.type != 'MESH' or o.name.startswith("_"):
            continue
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.verts.ensure_lookup_table()
        bm.edges.ensure_lookup_table()
        bm.faces.ensure_lookup_table()

        nm = sum(1 for e in bm.edges if not e.is_manifold)
        bd = sum(1 for e in bm.edges if e.is_boundary)
        lv = sum(1 for v in bm.verts if len(v.link_edges) == 0)
        le = sum(1 for e in bm.edges if len(e.link_faces) == 0)

        # Count connected components via BFS
        visited = set()
        comps = 0
        for v in bm.verts:
            if v.index in visited:
                continue
            comps += 1
            stack = [v]
            visited.add(v.index)
            while stack:
                cur = stack.pop()
                for e in cur.link_edges:
                    ov = e.other_vert(cur)
                    if ov.index not in visited:
                        visited.add(ov.index)
                        stack.append(ov)

        mw = o.matrix_world
        for v in bm.verts:
            p = mw @ v.co
            for k in range(3):
                total["bbox_min"][k] = min(total["bbox_min"][k], float(p[k]))
                total["bbox_max"][k] = max(total["bbox_max"][k], float(p[k]))

        ok = (nm == 0 and bd == 0 and lv == 0 and le == 0)
        info = dict(name=o.name, verts=len(bm.verts), faces=len(bm.faces),
                    non_manifold_edges=nm, boundary_edges=bd,
                    loose_verts=lv, loose_edges=le, components=comps, watertight=ok)
        per_obj.append(info)
        total["objects"] += 1
        total["verts"] += info["verts"]
        total["faces"] += info["faces"]
        total["non_manifold_edges"] += nm
        total["boundary_edges"] += bd
        total["loose_verts"] += lv
        total["loose_edges"] += le
        total["components"] += comps
        if not ok:
            total["watertight"] = False
        bm.free()

    total["bbox_min"] = [round(x, 4) for x in total["bbox_min"]]
    total["bbox_max"] = [round(x, 4) for x in total["bbox_max"]]
    total["per_object"] = per_obj
    return total


def export_glb(objs, path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        if o.type in ('MESH', 'EMPTY') and not o.name.startswith("_"):
            o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format='GLB',
        use_selection=True,
        export_apply=True,
    )


def save_blend(path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(path))
